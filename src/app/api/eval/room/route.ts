import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after } from "next/server";
import { db } from "@/lib/db";
import type { Day } from "@/lib/evalDays";
import { ARMS, pace, runDay, type Arm, type Outcome } from "@/lib/evalRoom";
import { MODEL } from "@/lib/llm";
import { handle } from "../../_util";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Runs the "making room" comparison in the background and keeps the first result of every day: a finished day is never run again.
 * ?arm=full&set=days starts the days that have no result yet; ?read=1 shows progress; ?read=full&arm=full returns the results.
 * Disabled in production.
 */
export const GET = handle(async (req: Request) => {
  if (process.env.VERCEL_ENV === "production") throw new Error("not found");
  const u = new URL(req.url), set = u.searchParams.get("set") === "days" ? "days" : "dev", run = u.searchParams.get("run") ?? "1";
  const d = await db(), pre = `evalroom:${run}:${set}:`;
  const arms = ARMS.filter((a) => (u.searchParams.get("arm") ?? "").split(",").includes(a));
  if (u.searchParams.get("read") === "full")
    return (await d.q<{ output: Outcome }>("select output from llm_cache where key like $1 order by key", [`${pre}${arms[0]}:%`])).map((r) => r.output);
  const have = new Set((await d.q<{ key: string }>("select key from llm_cache where key like $1", [`${pre}%`])).map((r) => r.key));
  if (u.searchParams.get("read")) {
    const rows = (await d.q<{ output: Outcome }>("select output from llm_cache where key like $1", [`${pre}%`])).map((r) => r.output);
    return Object.fromEntries(ARMS.map((a) => { const x = rows.filter((r) => r.arm === a); return [a, { days: x.length, seated: x.filter((r) => r.seated).length, harmful: x.reduce((n, r) => n + r.harmful.length, 0), asked: x.reduce((n, r) => n + r.asked.length, 0), aiCalls: x.reduce((n, r) => n + r.aiCalls, 0), aiFails: x.reduce((n, r) => n + r.aiFails, 0), noConsent: x.reduce((n, r) => n + r.noConsent.length, 0) }]; }));
  }
  if (u.searchParams.get("probe")) { // one bare call: what exactly does the AI service answer right now?
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, { method: "POST", headers: { "content-type": "application/json", "x-goog-api-key": process.env.GOOGLE_GENERATIVE_AI_API_KEY ?? "" }, body: JSON.stringify({ contents: [{ parts: [{ text: "Say ok" }] }] }) });
    const j = await r.json(); return { status: r.status, message: j.error?.message ?? "fine", details: j.error?.details?.filter((x: { violations?: unknown }) => x.violations) };
  }
  if (u.searchParams.get("pace")) pace.ms = Number(u.searchParams.get("pace"));
  const days: Day[] = JSON.parse(readFileSync(join(process.cwd(), "eval", "room", `${set}.json`), "utf8"));
  const from = Number(u.searchParams.get("from") ?? 1), to = Number(u.searchParams.get("to") ?? days.length);
  const todo: [Arm, Day][] = arms.flatMap((a) => days.filter((x) => x.id >= from && x.id <= to && !have.has(key(pre, a, x.id))).map((x): [Arm, Day] => [a, x]));
  const t0 = Date.now();
  after(async () => {
    for (const [arm, day] of todo) {
      if (Date.now() - t0 > 225_000) break; // leave room for the day in progress
      try {
        const o = await runDay(d, day, arm);
        if (o.aiFails) { console.error(`evalroom ${arm} day ${day.id}: ${o.aiFails} AI calls failed after six tries; not recorded, will run again`); continue; }
        await d.q("insert into llm_cache (key, output) values ($1, $2) on conflict (key) do nothing", [key(pre, arm, day.id), JSON.stringify(o)]);
      } catch (e) { console.error(`evalroom ${arm} day ${day.id} crashed`, e); }
    }
  });
  return { started: todo.length };
});
const key = (pre: string, arm: Arm, day: number) => `${pre}${arm}:${String(day).padStart(3, "0")}`;
