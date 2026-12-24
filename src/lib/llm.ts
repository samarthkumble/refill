import { createHash } from "node:crypto";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { generateObject } from "ai";
import type { z } from "zod";
import type { Db } from "./db";

export const MODEL = process.env.REFILL_MODEL ?? "gemini-3.5-flash-lite";
const ATTEMPTS = 3;
const TIMEOUT_MS = 7000;
const BREAKER_TRIP = 5;       // consecutive failed calls before the breaker opens
const BREAKER_OPEN_SEC = 60;  // how long callers skip the model and use rules instead

export type ModelResult<T> =
  | { ok: true; value: T; ms: number; attempts: number; cached: boolean }
  | { ok: false; error: string; ms: number; attempts: number };

class Retryable extends Error {
  constructor(msg: string, public retryAfterMs = 0) { super(msg); }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Exponential backoff with full jitter, so many callers hitting a 429 don't retry in lockstep. */
export const backoffMs = (attempt: number, rnd = Math.random) => Math.round(rnd() * 400 * 2 ** attempt);

function classify(e: unknown): Error {
  const err = e as { statusCode?: number; name?: string; message?: string; responseHeaders?: Record<string, string> };
  const status = err.statusCode;
  if (err.name === "AbortError" || err.name === "TimeoutError" || /aborted|timeout/i.test(err.message ?? "")) return new Retryable("timeout");
  if (status === 429 || (status && status >= 500)) {
    const ra = Number(err.responseHeaders?.["retry-after"]);
    return new Retryable(`http ${status}`, Number.isFinite(ra) ? Math.min(ra * 1000, 4000) : 0);
  }
  if (!status && /fetch failed|ECONN|network/i.test(err.message ?? "")) return new Retryable("network");
  return new Error(status ? `http ${status}: ${err.message}` : (err.message ?? String(e)));
}

async function breakerOpen(db: Db) {
  const [b] = await db.q<{ open_until: Date | null }>("select open_until from breakers where name = 'model'");
  return !!b?.open_until && b.open_until.getTime() > Date.now();
}

async function breakerRecord(db: Db, ok: boolean) {
  if (ok) {
    await db.q("insert into breakers (name, failures) values ('model', 0) on conflict (name) do update set failures = 0, open_until = null");
    return;
  }
  await db.q(
    `insert into breakers (name, failures) values ('model', 1)
     on conflict (name) do update set failures = breakers.failures + 1,
       open_until = case when breakers.failures + 1 >= $1 then now() + make_interval(secs => $2) else breakers.open_until end`,
    [BREAKER_TRIP, BREAKER_OPEN_SEC],
  );
}

/**
 * One structured model call with the failure handling a production agent needs:
 * a response cache (reproducible evaluations), a shared circuit breaker, a per-attempt timeout,
 * retries with jittered backoff on 429/5xx/timeouts, and optional injected failures for chaos tests.
 * It never throws; callers fall back to deterministic rules when it returns ok: false.
 */
export type ModelCall<T> = {
  db: Db;
  schema: z.ZodType<T>;
  system: string;
  prompt: string;
  promptVersion: string;
  chaosFailRate?: number;
  rnd?: () => number;
};

export async function callModel<T>(o: ModelCall<T>): Promise<ModelResult<T>> {
  if (o.db.model) { const { db, ...call } = o; return db.model!(call); }
  const t0 = Date.now();
  const rnd = o.rnd ?? Math.random;
  const key = createHash("sha256").update([MODEL, o.promptVersion, o.system, o.prompt].join("\u0000")).digest("hex");

  const [hit] = await o.db.q<{ output: T }>("select output from llm_cache where key = $1", [key]);
  if (hit && !o.chaosFailRate) {
    const parsed = o.schema.safeParse(hit.output);
    if (parsed.success) return { ok: true, value: parsed.data, ms: Date.now() - t0, attempts: 0, cached: true };
  }

  const apiKey = process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  if (!apiKey) return { ok: false, error: "no model key configured", ms: Date.now() - t0, attempts: 0 };
  if (await breakerOpen(o.db)) return { ok: false, error: "circuit breaker open", ms: Date.now() - t0, attempts: 0 };

  const google = createGoogleGenerativeAI({ apiKey });
  let lastError = "unknown";
  let attempts = 0;
  let realFailure = false; // injected chaos failures must not trip the breaker other clinics share
  for (let i = 0; i < ATTEMPTS; i++) {
    attempts++;
    try {
      if (o.chaosFailRate && rnd() < o.chaosFailRate) throw Object.assign(new Error("injected 429"), { statusCode: 429, injected: true });
      const { object } = await generateObject({
        model: google(MODEL),
        schema: o.schema,
        system: o.system,
        prompt: o.prompt,
        temperature: 0,
        maxRetries: 0,
        abortSignal: AbortSignal.timeout(TIMEOUT_MS),
      });
      await o.db.q("insert into llm_cache (key, output) values ($1, $2) on conflict (key) do nothing", [key, JSON.stringify(object)]);
      await breakerRecord(o.db, true);
      return { ok: true, value: object as T, ms: Date.now() - t0, attempts, cached: false };
    } catch (e) {
      const err = classify(e);
      lastError = err.message;
      if (!(e as { injected?: boolean }).injected) realFailure = true;
      if (!(err instanceof Retryable) || i === ATTEMPTS - 1) break;
      await sleep(Math.max(err.retryAfterMs, backoffMs(i, rnd)));
    }
  }
  if (realFailure) await breakerRecord(o.db, false);
  return { ok: false, error: lastError === "http 429" && !realFailure ? "injected 429" : lastError, ms: Date.now() - t0, attempts };
}
