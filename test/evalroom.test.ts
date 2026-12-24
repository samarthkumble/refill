import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import type { Db } from "../src/lib/db";
import type { Day } from "../src/lib/evalDays";
import { pace, runDay } from "../src/lib/evalRoom";

pace.ms = 0; // the pause between AI calls is for the real service only

/** The comparison's own plumbing, with a crude fake model: does every version finish, and are consent and double booking counted right? */
vi.mock("../src/lib/llm", async (orig) => {
  const real = await orig<typeof import("../src/lib/llm")>();
  return { ...real, callModel: async (o: Parameters<typeof real.callModel>[0]) => {
    if (o.db.model) return real.callModel(o);
    const v = o.promptVersion, ok = (value: unknown) => ({ ok: true, value: o.schema.parse(value), ms: 1, attempts: 1, cached: false });
    if (v.startsWith("move-reply")) {
      const t = /Reply: """([\s\S]*)"""/.exec(o.prompt)![1].toLowerCase(), base = { from: null, to: null, days: [], unmet: false, danger: "none", confidence: 0.9, gloss: "x" };
      const after = /(?:after|come after) (\d+) (am|pm)/.exec(t);
      if (after) return ok({ ...base, answer: "conditional", from: `${String((Number(after[1]) % 12) + (after[2] === "pm" ? 12 : 0)).padStart(2, "0")}:00` });
      return ok({ ...base, answer: /not then|can't then|time no|aagalla,|us time nahi|sirf|matra|before|pehle|olage/.test(t) ? "no" : /^(yes|ok|sure|sari|houdu|haan|ji|theek)/.test(t) ? "yes" : "no" });
    }
    if (v.startsWith("need")) return ok({ pain: true, danger: "none", from: null, to: null, late_minutes: null, gloss: "x" });
    if (v.startsWith("notes")) return ok({ notes: [...o.prompt.matchAll(/^(B\d+) \|/gm)].map((m) => ({ booking: m[1], leave_alone: true, because: "x", days: [], from: null, to: null })) });
    if (v.startsWith("planner")) return ok({ why: "x", tool: "ask_patients", plan: "P1", avoid: [] });
    if (v.startsWith("agent")) { // books without asking anybody: the scorer must notice
      const n = (o.prompt.match(/→/g) ?? []).length, a = /V(\d+) \| Dr. Rao \| (\d\d:\d\d)-\S+ \| \w+ \| (?:Cleaning|Filling|Consultation)/.exec(o.prompt), mins = (x: string) => Number(x.slice(0, 2)) * 60 + Number(x.slice(3));
      const gaps = [...o.prompt.matchAll(/(\d{4}-\d\d-\d\d) \([A-Z]\w+\), Dr. Rao: (.*)/g)].flatMap((m) => [...m[2].matchAll(/(\d\d:\d\d)-(\d\d:\d\d)/g)].map((g) => [m[0], m[1], g[1], g[2]]));
      const d = gaps.find((g) => mins(g[3]) - mins(g[2]) >= 45)!;
      return ok(n || !a ? { thought: "x", tool: "finish", booking: null, date: null, time: null, dentist: null } : { thought: "x", tool: "move_patient", booking: `V${a[1]}`, date: d[1], time: d[2], dentist: "Dr. Rao" });
    }
    return ok({ intent: "other", time: null, confidence: 0.9, language: "en", gloss: "x" });
  } };
});
const none: Db = { q: async () => [] as never, tx: async (f) => f(none) };
const days: Day[] = JSON.parse(readFileSync("eval/room/dev.json", "utf8"));

describe("the comparison", () => {
  it("runs the product versions to an end, and nobody is moved without a yes", async () => {
    for (const day of days.slice(0, 4)) for (const arm of ["ignore", "skip", "full"] as const) {
      const o = await runDay(none, day, arm);
      if (process.env.SHOW) console.log(day.id, arm, day.possible, o.seated, o.end, o.asked.length, o.harmful, o.moved, o.log.join("\n  "));
      expect(["done", "failed"], `${arm} day ${day.id}: ${o.end}`).toContain(o.end);
      expect(o.noConsent).toEqual([]);
      expect(o.seated).toBe(o.end === "done");
      expect(o.half).toBe(false);
      if (arm === "skip") expect(o.harmful).toEqual([]);
    }
  }, 120_000);
  it("notices an agent that moves people without asking", async () => {
    const o = await runDay(none, days[0], "agent");
    expect(o.moved.length).toBe(1);
    expect(o.noConsent).toEqual(o.moved);
    expect(o.half).toBe(true);
  }, 60_000);
});
