/**
 * npm run eval:triage — scores triage on the 150 labelled messages: keyword baseline vs the model.
 * Model outputs come from eval/triage-cache.json (recorded from a real run), so no key is needed to reproduce.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { pgliteDb } from "../src/lib/db";
import { loadRows, runBaseline, runModel, score } from "../src/lib/evalTriage";
import { MODEL } from "../src/lib/llm";

(async () => {
  delete process.env.GOOGLE_GENERATIVE_AI_API_KEY; // only recorded outputs: a missing one shows up as a rules fallback
  const rows = loadRows();
  const base = score(rows, runBaseline(rows));
  const db = await pgliteDb();
  const cachePath = "eval/triage-cache.json";
  let model: ReturnType<typeof score> | null = null, fallbacks = 0;
  if (existsSync(cachePath)) {
    for (const c of JSON.parse(readFileSync(cachePath, "utf8")) as { key: string; output: unknown }[])
      await db.q("insert into llm_cache (key, output) values ($1, $2) on conflict do nothing", [c.key, JSON.stringify(c.output)]);
    const preds = await runModel(db, rows, 1);
    fallbacks = preds.filter((p) => p.source !== "model").length;
    model = score(rows, preds);
  }
  const pct = (a: number, b: number) => `${a}/${b} (${Math.round((a / b) * 100)}%)`;
  const line = (name: string, s: ReturnType<typeof score>) =>
    `| ${name} | ${pct(s.intentOk, s.n)} | ${pct(s.actionOk, s.n)} | ${s.wrongAction} | ${s.missedToHandoff} | ${pct(s.timeOk, s.timeN)} |`;
  const langs = Object.keys(base.perLang).sort();
  const md = [
    `# Triage evaluation`,
    ``,
    `${rows.length} hand-labelled patient messages (\`eval/triage.jsonl\`, committed before the first model run). Model: \`${MODEL}\`, temperature 0.`,
    `"Right action" is what Refill would actually do: act on a confident accept/decline/cancel/confirm/counter, otherwise hand off to the front desk.`,
    `A **wrong action** changes a booking or offer incorrectly; a **needless handoff** is safe but costs the receptionist a minute.`,
    ``,
    `| | Intent right | Right action | Wrong actions | Needless handoffs | Counter time exact |`,
    `|---|---|---|---|---|---|`,
    line("Keyword baseline", base),
    model ? line("Refill (model)", model) : `| Refill (model) | not run yet | | | | |`,
    ``,
    `## By language (intent right)`,
    ``,
    `| Language | Baseline | Refill |`,
    `|---|---|---|`,
    ...langs.map((l) => `| ${l} | ${pct(...base.perLang[l])} | ${model ? pct(...model.perLang[l]) : "-"} |`),
    ``,
    `## By intent (intent right)`,
    ``,
    `| Intent | Baseline | Refill |`,
    `|---|---|---|`,
    ...Object.keys(base.perIntent).map((k) => `| ${k} | ${pct(...base.perIntent[k])} | ${model ? pct(...model.perIntent[k]) : "-"} |`),
    ``,
    model ? `## Every Refill mistake\n\n${model.errors.length ? model.errors.map((e) => `- #${e.id} "${e.text}": expected **${e.gold}**, got ${e.got}`).join("\n") : "None."}` : "",
    model && fallbacks ? `\n${fallbacks} message(s) had no recorded model output and were scored with the rules fallback.` : "",
    ``,
    `## Every baseline mistake`,
    ``,
    base.errors.map((e) => `- #${e.id} "${e.text}": expected **${e.gold}**, got ${e.got}`).join("\n"),
  ].join("\n");
  writeFileSync("eval/triage-results.md", md + "\n");
  console.log(md.split("## By language")[0]);
  process.exit(0);
})();
