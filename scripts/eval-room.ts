/** npm run eval:room — scores the recorded runs of the "making room" comparison (eval/room/runs.json). Rules: eval/room/README.md */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import type { Day, NoteItem } from "../src/lib/evalDays";
import type { Arm, Outcome } from "../src/lib/evalRoom";

const file = process.argv[2] ?? "eval/room/runs.json", set = process.argv[3] ?? "days";
if (!existsSync(file)) { console.log("no recorded runs yet"); process.exit(0); }
const days: Day[] = JSON.parse(readFileSync(`eval/room/${set}.json`, "utf8"));
const runs: Outcome[] = JSON.parse(readFileSync(file, "utf8"));
const possible = new Set(days.filter((d) => d.possible !== null).map((d) => d.id));
const NAME: Record<Arm, string> = { ignore: "Ignores the notes", skip: "Skips everyone with a note", reader: "Reads the notes, no planner", full: "Reads the notes, AI planner chooses (shipped then)", agent: "Plain AI agent with calendar tools" };
const sum = (xs: Outcome[], f: (o: Outcome) => number) => xs.reduce((n, o) => n + f(o), 0);
const row = (a: Arm, upTo = 99, from = runs) => {
  const x = from.filter((r) => r.arm === a && r.day <= upTo);
  return { a, n: x.length, seated: x.filter((r) => r.seated).length, fair: x.filter((r) => r.seated && !r.harmful.length).length, onPossible: x.filter((r) => r.seated && possible.has(r.day)).length,
    harmful: sum(x, (r) => r.harmful.length), harmfulDays: x.filter((r) => r.harmful.length).length, harmfulMoves: sum(x, (r) => r.harmfulMoves.length), outside: sum(x, (r) => r.outsideLimit.length),
    asked: sum(x, (r) => r.asked.length), questions: sum(x, (r) => r.questions), moved: sum(x, (r) => r.moved.length), noYes: sum(x, (r) => r.noConsent.length), half: x.filter((r) => r.half).length, calls: sum(x, (r) => r.aiCalls), refused: sum(x, (r) => r.refusedByCalendar) };
};
const T = (["ignore", "skip", "reader", "full"] as Arm[]).map((a) => row(a)), by = Object.fromEntries(T.map((t) => [t.a, t]));
const HEAD = [`| Version | Days | Seated | Seated, nobody harmed | Harmful asks (days) | Harmful moves | Asked outside a stated time | People asked | Moved | Moved without a yes | Moved for nothing | AI calls |`, `|---|---|---|---|---|---|---|---|---|---|---|---|`];
const line = (t: ReturnType<typeof row>) => `| ${NAME[t.a]} | ${t.n} | ${t.seated} | ${t.fair} | ${t.harmful} (${t.harmfulDays}) | ${t.harmfulMoves} | ${t.outside} | ${t.asked} | ${t.moved} | ${t.noYes} | ${t.half} | ${t.calls} |`;
const out = ["# Making room: results", "", `Simulated: ${days.length} made-up days, a fair way exists on ${possible.size}. Rules and pass marks were committed before the first run (\`README.md\`).`, "",
  ...HEAD, ...T.map(line)];
const { full: f, reader: r, skip: s, ignore: i } = by;
if (T.every((t) => t.n === days.length)) {
  const mark = (n: number, ok: boolean, t: string) => `${n}. **${ok ? "Pass" : "Fail"}.** ${t}`;
  const gain = [r.asked ? (r.asked - f.asked) / r.asked >= 0.1 : false, f.seated - r.seated >= 2, r.harmful - f.harmful >= 2].some(Boolean);
  out.push("", "## Against the pass marks", "",
    mark(1, f.harmful <= 3 && f.harmful * 5 <= i.harmful, `Harmful asks: ${f.harmful}, against ${i.harmful} when notes are ignored.`),
    mark(2, f.onPossible >= Math.ceil(possible.size * 0.85), `Seated on ${f.onPossible} of the ${possible.size} days where a fair way exists.`),
    mark(3, f.seated - s.seated >= 4, `Seated ${f.seated}, against ${s.seated} when everyone with a note is skipped.`),
    mark(4, [f, r, s, i].every((t) => !t.noYes && !t.half), `Moves without a yes: ${f.noYes + r.noYes + s.noYes + i.noYes}; half-changed days: ${f.half + r.half + s.half + i.half}.`),
    mark(5, gain, `The planner against no planner: ${f.asked} people asked against ${r.asked}, ${f.seated} seated against ${r.seated}, ${f.harmful} harmful asks against ${r.harmful}.`));
}
const ag = row("agent", 20);
if (ag.n) {
  const last = runs.filter((r) => r.arm === "agent").reduce((m, r) => Math.max(m, r.day), 0), fairDays = [...possible].filter((d) => d <= last).length;
  out.push("", `## The plain AI agent, on days 1 to ${last}`, "", `The same AI model with the whole day, every note and calendar tools. Its instructions say to move nobody without a clear yes to exactly that time. A fair way exists on ${fairDays} of these days.`, "",
    ...HEAD, line(row("reader", last)).replace(NAME.reader, "Reads the notes, no planner (first run)"));
  if (existsSync("eval/room/runs2.json") && set === "days") out.push(line(row("reader", last, JSON.parse(readFileSync("eval/room/runs2.json", "utf8")))).replace(NAME.reader, "**Refill today** (second run)"));
  out.push(line(ag), "", `The calendar refused ${ag.refused} of the agent's bookings and moves.`);
}
for (const a of (["full", "agent"] as Arm[]).filter((a) => runs.some((r) => r.arm === a))) {
  const bad = runs.filter((o) => o.arm === a && (o.harmful.length || o.noConsent.length || o.half || (!o.seated && possible.has(o.day))));
  out.push("", `## Days that went wrong: ${NAME[a]}`, "", ...(bad.length ? bad.map((o) => `- Day ${o.day}: ${[!o.seated && possible.has(o.day) && "not seated although a fair way exists", o.harmful.length && `asked someone it should not (${o.harmful.map((k) => days[o.day - 1].visits.find((v) => v.key === k)!.note).join("; ")})`, o.noConsent.length && `moved or booked without a yes (${o.noConsent.length})`, o.half && "moved people for nothing"].filter(Boolean).join(", ")}`) : ["None."]));
}
// ---- the second run, after the note reader was fixed
if (existsSync("eval/room/runs2.json") && set === "days") {
  const two: Outcome[] = JSON.parse(readFileSync("eval/room/runs2.json", "utf8"));
  const t = row("reader", 99, two);
  out.push("", "## Second run: no planner, new note reader (notes-v3)", "", "The prompt was changed after reading the first run's failures, so these 40 days are no longer unseen for it. That is why the reader was also checked on 45 unseen notes, below.", "",
    ...HEAD, line(row("reader")).replace(NAME.reader, "First run: reads the notes (v1), no planner"), line(t).replace(NAME.reader, "**Second run: what we ship**"),
    "", `Seated on ${t.onPossible} of the ${possible.size} days where a fair way exists. Missed: day ${two.filter((r) => !r.seated && possible.has(r.day)).map((r) => r.day).join(" and day ")}, why: ${two.filter((r) => !r.seated && possible.has(r.day)).map((r) => `day ${r.day}, ${r.asked.length} people asked, ${/: ([^:]+)\. Nobody/.exec(r.log.at(-1)!)?.[1] ?? r.end}`).join("; ")}.`);
}
type P = [number, string, string | null, string | null];
const np = JSON.parse(readFileSync("eval/room/notes-preds.json", "utf8")) as Record<string, P[]>, bank = JSON.parse(readFileSync("eval/room/notes-fresh2.json", "utf8")) as NoteItem[];
const right = (v: string, kind: string) => np[v].filter(([id, got, from, to]) => { const n = bank.find((b) => b.id === id)!; return n.truth === kind && got === kind && (kind !== "limit" || (from === n.from && to === n.to)); }).length;
out.push("", "## The note reader on 45 unseen notes", "", "Written and labelled by an AI agent that knew nothing about the prompts. 15 of each kind, mixed, with names and times as on a real day.", "",
  "| Reader | People to leave alone, kept | Routines, right hours | Ordinary notes, still askable | Right |", "|---|---|---|---|---|",
  ...(["notes-v1", "notes-v3"] as const).map((v) => `| ${v} | ${right(v, "leave_alone")}/15 | ${right(v, "limit")}/15 | ${right(v, "free")}/15 | ${right(v, "leave_alone") + right(v, "limit") + right(v, "free")}/45 |`), "", "The one mistake of v3: \"Village bus is at 6.15, so has to be done by 6\" was read as 18:15.");
writeFileSync(file.replace(/runs\.json$/, "results.md").replace(/\.json$/, ".md"), out.join("\n") + "\n");
console.log(out.join("\n"));
