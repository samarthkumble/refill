/**
 * npm run eval:triage — scores triage on the labelled sets: keyword baseline vs the model.
 * Model predictions were recorded from real runs (eval/triage-preds.json) so this re-scores them without a key.
 * The main set (150) is the development set; the held-out set (59) was committed before the first model run and
 * was never looked at while changing the prompt.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { loadRows, runBaseline, score, type Pred, type Row } from "../src/lib/evalTriage";
import type { IntentName } from "../src/lib/triage";

type Compact = [number, IntentName, string | null, number, number, string | null];
type Recorded = { model: string; runs: { prompt: string; set: "main" | "holdout" | "global"; preds: Compact[] }[] };

const pct = (a: number, b: number) => `${a}/${b} (${Math.round((a / b) * 100)}%)`;
const line = (name: string, s: ReturnType<typeof score>) =>
  `| ${name} | ${pct(s.intentOk, s.n)} | ${pct(s.actionOk, s.n)} | ${s.wrongAction} | ${s.missedToHandoff} | ${pct(s.timeOk, s.timeN)} |`;
const head = ["| | Intent right | Right action | Wrong actions | Needless handoffs | Counter time exact |", "|---|---|---|---|---|---|"];

const rec: Recorded | null = existsSync("eval/triage-preds.json") ? JSON.parse(readFileSync("eval/triage-preds.json", "utf8")) : null;
const toPreds = (c: Compact[]): Pred[] => c.map(([id, intent, time, confidence, isModel, error]) => ({ id, intent, time, confidence, source: isModel ? "model" : "rules", error: error ?? undefined }));

const out: string[] = ["# Triage evaluation", ""];
out.push("Two hand-labelled sets of patient WhatsApp messages in English, Kannada, Hindi and Latin-script mixes (Kanglish, Hinglish):");
out.push("- **main** (150, `eval/triage.jsonl`): committed before the first model run; used to find mistakes and change the prompt.");
out.push("- **held-out** (59, `eval/triage-holdout.jsonl`): committed before the first model run and never looked at while changing the prompt. This is the honest number.");
out.push("");
out.push("\"Right action\" is what Refill would actually do: act on a confident accept, decline, cancel, confirm or counter, and otherwise hand off to the front desk.");
out.push("A **wrong action** changes a booking or offer incorrectly. A **needless handoff** is safe but costs the receptionist a minute.");
if (rec) out.push("", `Model: \`${rec.model}\`, temperature 0. Rows the model could not answer (rate limits) are scored with the rules fallback and counted below.`);

for (const set of ["holdout", "main", "global"] as const) {
  const rows: Row[] = loadRows(set);
  out.push("", `## ${set === "holdout" ? "Held-out set" : set === "global" ? "Spanish, French and German (written for global judges; never used for tuning)" : "Main set"} (${rows.length} messages)`, "", ...head, line("Keyword baseline", score(rows, runBaseline(rows))));
  for (const run of rec?.runs.filter((r) => r.set === set) ?? []) {
    const preds = toPreds(run.preds);
    const s = score(rows, preds);
    const fb = preds.filter((p) => p.source !== "model").length;
    out.push(line(`Refill, prompt ${run.prompt}${fb ? ` (${fb} fallbacks)` : ""}`, s));
  }
  const last = rec?.runs.filter((r) => r.set === set).at(-1);
  if (last) {
    const s = score(rows, toPreds(last.preds));
    out.push("", `By language (intent right), prompt ${last.prompt}: ` + Object.entries(s.perLang).map(([l, [a, b]]) => `${l} ${pct(a, b)}`).join(", "));
    out.push("", `Every mistake, prompt ${last.prompt}:`, "", s.errors.length ? s.errors.map((e) => `- #${e.id} "${e.text}": expected **${e.gold}**, got ${e.got}`).join("\n") : "None.");
  }
}
writeFileSync("eval/triage-results.md", out.join("\n") + "\n");
console.log(out.join("\n").split("By language")[0]);
