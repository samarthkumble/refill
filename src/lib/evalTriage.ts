import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Db } from "./db";
import { triage, triageRules, type IntentName } from "./triage";

export type Row = { id: number; text: string; offer: string | null; booking: string | null; intent: IntentName; time: string | null; lang: string };
export type SetName = "main" | "holdout" | "global";
const FILES: Record<SetName, string> = { main: "triage.jsonl", holdout: "triage-holdout.jsonl", global: "triage-global.jsonl" };
export const loadRows = (set: SetName = "main"): Row[] =>
  readFileSync(join(process.cwd(), "eval", FILES[set]), "utf8").trim().split("\n").map((l) => JSON.parse(l));

export type Pred = { id: number; intent: IntentName; time: string | null; confidence: number; source: "model" | "rules" | "baseline"; error?: string };

/** Runs the model (through the cache) over every row, a few at a time to stay inside rate limits. */
export async function runModel(db: Db, rows: Row[], concurrency = 4, paceMs = 0): Promise<Pred[]> {
  const out: Pred[] = [];
  let i = 0;
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (i < rows.length) {
      const r = rows[i++];
      const x = await triage(db, r.text, { offer: r.offer, booking: r.booking });
      if (paceMs && !("cached" in x.meta && x.meta.cached)) await new Promise((res) => setTimeout(res, paceMs)); // free-tier requests per minute
      out.push({ id: r.id, intent: x.intent.intent, time: x.intent.time, confidence: x.intent.confidence, source: x.source, error: "error" in x.meta ? x.meta.error : undefined });
    }
  }));
  return out.sort((a, b) => a.id - b.id);
}

export const runBaseline = (rows: Row[]): Pred[] =>
  rows.map((r) => { const x = triageRules(r.text, { offer: r.offer, booking: r.booking }); return { id: r.id, intent: x.intent, time: x.time, confidence: x.confidence, source: "baseline" }; });

const STATE_CHANGING: IntentName[] = ["accept", "decline", "counter", "cancel", "confirm"];

/** What Refill would actually do with a prediction: act (only when confident) or hand off to the front desk. */
export function action(p: Pred): string {
  if (p.intent === "counter" && p.time) return `counter ${p.time}`;
  if (STATE_CHANGING.includes(p.intent) && p.intent !== "counter" && p.confidence >= 0.6) return p.intent;
  return "handoff";
}
export function goldAction(r: Row): string {
  if (r.intent === "counter") return `counter ${r.time}`;
  return STATE_CHANGING.includes(r.intent) ? r.intent : "handoff";
}

export function score(rows: Row[], preds: Pred[]) {
  const byId = new Map(preds.map((p) => [p.id, p]));
  let intentOk = 0, actionOk = 0, wrongAction = 0, missedToHandoff = 0, timeOk = 0, timeN = 0;
  const perLang: Record<string, [number, number]> = {};
  const perIntent: Record<string, [number, number]> = {};
  const errors: { id: number; text: string; gold: string; got: string }[] = [];
  for (const r of rows) {
    const p = byId.get(r.id)!;
    const ok = p.intent === r.intent;
    intentOk += +ok;
    (perLang[r.lang] ??= [0, 0])[1]++; if (ok) perLang[r.lang][0]++;
    (perIntent[r.intent] ??= [0, 0])[1]++; if (ok) perIntent[r.intent][0]++;
    if (r.intent === "counter") { timeN++; if (p.time === r.time) timeOk++; }
    const a = action(p), g = goldAction(r);
    if (a === g) actionOk++;
    else if (a === "handoff") missedToHandoff++;
    else wrongAction++;
    if (a !== g) errors.push({ id: r.id, text: r.text, gold: g, got: `${a} (${p.intent}${p.time ? " " + p.time : ""}, ${Math.round(p.confidence * 100)}%)` });
  }
  return { n: rows.length, intentOk, actionOk, wrongAction, missedToHandoff, timeOk, timeN, perLang, perIntent, errors };
}
