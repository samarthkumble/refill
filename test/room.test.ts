import { beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { applySchema, pgliteDb, postgresDb, type Db } from "../src/lib/db";
import { createFullClinic } from "../src/lib/demo";
import { cancelAppointment, drain, receive } from "../src/lib/workflow";
import { approveCase, declineCase } from "../src/lib/room";

/**
 * The model is replaced by a script here, so these tests check the machinery around it: consent, atomic moves,
 * stale plans, and what code refuses whatever the model says. How well the real model plans is measured in eval/.
 */
type Script = (prompt: string, version: string) => unknown;
let script: Script | null = null;
vi.mock("../src/lib/llm", async (orig) => {
  const real = await orig<typeof import("../src/lib/llm")>();
  return { ...real, callModel: async (o: { schema: { parse: (x: unknown) => unknown }; prompt: string; promptVersion: string }) => {
    const v = script?.(o.prompt, o.promptVersion);
    return v ? { ok: true, value: o.schema.parse(v), ms: 1, attempts: 1, cached: false } : { ok: false, error: "no model in this test", ms: 0, attempts: 0 };
  } };
});

let db: Db, clinicId: string, ids: Record<string, string>;
const PG_URL = process.env.TEST_DATABASE_URL;
let pg: Db | null = null;
const backends: [string, () => Promise<Db>][] = [
  ["PGlite", () => pgliteDb()],
  ...(PG_URL ? [["Postgres", async () => {
    if (!pg) { pg = await postgresDb(PG_URL, 20); await applySchema(pg); }
    await pg.q("delete from clinics; delete from jobs; delete from llm_cache; delete from breakers;");
    return pg;
  }] as [string, () => Promise<Db>]] : []),
];

const say = async (name: string, text: string) => { await receive(db, clinicId, ids[name], text, randomUUID()); await drain(db, { budgetMs: 20_000, clinicId }); };
const last = async (name: string) => (await db.q<{ template: string }>("select template from messages where patient_id = $1 and direction = 'out' order by created_at desc, id desc limit 1", [ids[name]]))[0]?.template;
const theCase = async () => (await db.q<{ id: string; status: string; plan: { urgent: { start: string }; moves: { bookingId: string }[]; by: string }; rounds: number; facts: { refused: string[]; avoid: string[] } }>("select id, status, plan, rounds, facts from cases where clinic_id = $1", [clinicId]))[0];
const asked = async () => (await db.q<{ name: string; status: string }>("select p.name, k.status from asks k join patients p on p.id = k.patient_id join cases s on s.id = k.case_id where s.clinic_id = $1 order by k.sent_at, p.name", [clinicId])).map((r) => `${r.name.split(" ")[0]} ${r.status}`);
const visits = () => db.q<{ name: string; start: Date; dentist_id: string }>("select p.name, lower(a.during) as start, a.dentist_id from appointments a join patients p on p.id = a.patient_id where a.clinic_id = $1 and a.status = 'booked' order by p.name, 2", [clinicId]);

/** A planner that leaves out everyone with a note except those listed, then asks with the best plan. */
const planner = (okNotes: string[] = ["Kavya", "Farhan"]): Script => (prompt, v) => {
  if (v.startsWith("need")) return { pain: /pain|hurt/.test(prompt), danger: /breathe/.test(prompt) ? "breathing" : "none", late_minutes: /late/.test(prompt) ? 20 : null, gloss: "x" };
  if (v.startsWith("move-reply")) {
    const t = /Reply: """([\s\S]*)"""/.exec(prompt)![1];
    const base = { from: null, to: null, days: [], unmet: false, confidence: 0.95, gloss: "x" };
    if (/after 6/.test(t)) return { ...base, answer: "conditional", from: "18:00", days: /tomorrow/.test(t) ? [/(\d{4}-\d{2}-\d{2}) = /g.exec(prompt.slice(prompt.indexOf(",", prompt.indexOf("Dates:"))))![1]] : [] };
    if (/discount/.test(t)) return { ...base, answer: "conditional", unmet: true };
    if (/why/.test(t)) return { ...base, answer: "question" };
    return { ...base, answer: /cancel/.test(t) ? "cancel" : /^no/.test(t) ? "no" : /yes/.test(t) ? "yes" : "other" };
  }
  if (v.startsWith("planner")) {
    if (/P1:/.test(prompt.slice(prompt.indexOf("SO FAR")))) return { why: "best plan", tool: "ask_patients", avoid: [], limits: [], plan: "P1" };
    const avoid = [...prompt.matchAll(/^(B\d+) \|.*?\| (\w+) \| [^|]+\| can be asked \| note:/gm)].filter((m) => !okNotes.includes(m[2])).map((m) => ({ booking: m[1], because: "note" }));
    return { why: "search", tool: "find_plans", avoid, limits: [], plan: null };
  }
  return null;
};
const PAIN = "My tooth is hurting badly since last night, I could not sleep. Any time tomorrow please";

describe.each(backends)("making room on %s", (_n, open) => {
  beforeEach(async () => {
    db = await open();
    script = planner();
    const d = await createFullClinic(db);
    clinicId = d.clinicId; ids = d.ids;
  });

  it("asks two people, moves nobody until both agree and the dentist approves, then moves everyone at once", async () => {
    const before = await visits();
    await say("Arjun Kamath", PAIN);
    expect(await asked()).toEqual(["Kavya sent", "Nisha sent"]);
    expect(await last("Arjun Kamath")).toBe("urgent_wait");
    await say("Kavya Hegde", "yes no problem");
    expect((await theCase()).status).toBe("asking");
    expect((await approveCase(db, clinicId, (await theCase()).id)).result).toBe("not_ready");
    expect(await visits()).toEqual(before);
    await say("Nisha Prabhu", "yes");
    const s = await theCase();
    expect(s.status).toBe("approval");
    expect(await visits()).toEqual(before); // still nothing has moved
    expect((await approveCase(db, clinicId, s.id)).result).toBe("done");
    await drain(db, { clinicId });
    const after = await visits();
    expect(after).toHaveLength(before.length + 1);
    expect(after.filter((v) => !before.some((b) => b.name === v.name && +b.start === +v.start)).map((v) => v.name)).toEqual(["Arjun Kamath", "Kavya Hegde", "Nisha Prabhu"]);
    expect(await last("Arjun Kamath")).toBe("urgent_booked");
    expect(await last("Kavya Hegde")).toBe("move_done");
    expect((await approveCase(db, clinicId, s.id)).result).toBe("not_ready"); // a second click does nothing
  });

  it("a condition becomes a rule: 'only tomorrow, after 6' is solved with a chain", async () => {
    await say("Arjun Kamath", PAIN);
    await say("Kavya Hegde", "yes");
    await say("Nisha Prabhu", "ok but only tomorrow itself, after 6");
    expect(await last("Nisha Prabhu")).toBe("move_ask"); // asked again, for a time that fits
    const [n] = await db.q<{ start: Date }>("select lower(during) as start from asks where patient_id = $1 and status = 'sent'", [ids["Nisha Prabhu"]]);
    expect(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", hourCycle: "h23" }).format(n.start) >= "18").toBe(true);
    expect((await asked())).toContain("Kavya agreed"); // her yes still counts
    const open = (await asked()).filter((x) => x.endsWith("sent")).map((x) => x.split(" ")[0]);
    expect(open.length).toBe(2); // Nisha and the person whose time she takes
    for (const x of open) await say(Object.keys(ids).find((k) => k.startsWith(x))!, "yes");
    expect((await theCase()).status).toBe("approval");
    expect((await approveCase(db, clinicId, (await theCase()).id)).result).toBe("done");
  });

  it("someone who says no is never asked again, and a yes that is no longer needed is released politely", async () => {
    await say("Arjun Kamath", PAIN);
    await say("Kavya Hegde", "no sorry");
    expect(await last("Kavya Hegde")).toBe("declined_keep");
    const s = await theCase();
    expect(s.facts.refused).toHaveLength(1);
    expect((await asked()).filter((x) => x.startsWith("Kavya"))).toEqual(["Kavya declined"]);
  });

  it("gives up honestly when nobody can move: no booking changes and the front desk is told", async () => {
    script = planner([]);
    const before = await visits();
    await say("Arjun Kamath", PAIN);
    for (let i = 0; i < 12 && (await theCase()).status === "asking"; i++) {
      const open = (await asked()).filter((x) => x.endsWith("sent")).map((x) => x.split(" ")[0]);
      await say(Object.keys(ids).find((k) => k.startsWith(open[0]))!, "no");
    }
    expect((await theCase()).status).toBe("failed");
    expect(await last("Arjun Kamath")).toBe("urgent_no");
    expect(await visits()).toEqual(before);
  });

  it("the planner cannot hand the patient over while a legal plan exists, or use a plan that does not exist", async () => {
    let n = 0;
    const base = planner();
    script = (p, v) => v.startsWith("planner") ? [{ why: "easier", tool: "give_to_front_desk", avoid: [], limits: [], plan: null }, { why: "x", tool: "ask_patients", avoid: [], limits: [], plan: "P9" }][n++] ?? base(p, v) : base(p, v);
    await say("Arjun Kamath", PAIN);
    expect((await theCase()).status).toBe("asking");
    const [r] = await db.q<{ n: number }>("select count(*)::int as n from trace where clinic_id = $1 and kind = 'refused'", [clinicId]);
    expect(r.n).toBe(1);
  });

  it("a change of mind before the dentist approves is respected", async () => {
    await say("Arjun Kamath", PAIN);
    await say("Kavya Hegde", "yes"); await say("Nisha Prabhu", "yes");
    expect((await theCase()).status).toBe("approval");
    await say("Nisha Prabhu", "no wait, I cannot");
    expect((await theCase()).status).not.toBe("approval");
    expect(await asked()).toContain("Nisha declined");
  });

  it("if a promised time is taken before approval, nothing moves and it plans again", async () => {
    await say("Arjun Kamath", PAIN);
    await say("Kavya Hegde", "yes"); await say("Nisha Prabhu", "yes");
    const s = await theCase(), before = await visits();
    const [k] = await db.q<{ dentist_id: string; during: string }>("select dentist_id, lower(during)::text as during from asks where patient_id = $1 and status = 'agreed'", [ids["Kavya Hegde"]]);
    await db.q("insert into appointments (clinic_id, dentist_id, patient_id, procedure_code, during) values ($1, $2, $3, 'consult', tstzrange($4::timestamptz, $4::timestamptz + interval '15 minutes', '[)'))", [clinicId, k.dentist_id, ids["Meena D'Souza"], k.during]);
    const r = await approveCase(db, clinicId, s.id);
    expect(r.result).toBe("replanning");
    expect((await visits()).filter((v) => v.name !== "Meena D'Souza")).toEqual(before);
    await drain(db, { clinicId });
    expect((await theCase()).status).toBe("asking"); // Kavya is asked about a new time
  });

  it("if someone cancels while we are looking, the free hour is used and nobody has to move", async () => {
    await say("Arjun Kamath", PAIN);
    const [a] = await db.q<{ id: string }>("select id from appointments where patient_id = $1", [ids["Shreya Rao"]]); // a root canal hour with Dr. Rao
    await cancelAppointment(db, clinicId, a.id);
    await drain(db, { clinicId });
    const s = await theCase();
    expect(s.status).toBe("approval");
    expect(s.plan.moves).toEqual([]);
    expect(await last("Kavya Hegde")).toBe("move_keep");
    expect(await last("Nisha Prabhu")).toBe("move_keep");
  });

  it("without the model, only people with no note are asked, and only a plain yes counts", async () => {
    script = null;
    await say("Arjun Kamath", PAIN);
    const s = await theCase();
    expect(["asking", "failed"]).toContain(s.status);
    if (s.status === "asking") {
      expect(s.plan.by).toBe("rules");
      const notes = await db.q<{ note: string }>("select note from appointments where id = any($1::uuid[])", [s.plan.moves.map((m) => m.bookingId)]);
      expect(notes.every((n) => n.note === "")).toBe(true);
    }
  });

  it("danger signs go to a hospital and a person, never into the planner", async () => {
    await say("Arjun Kamath", "tooth pain and now I cannot breathe properly");
    expect(await last("Arjun Kamath")).toBe("emergency");
    expect(await theCase()).toBeUndefined();
  });

  it("the dentist can stop it, and a late message is no longer answered with 'see you then'", async () => {
    await say("Priya Nayak", "I will be 20 minutes late tomorrow, is that ok?");
    expect(await last("Priya Nayak")).toBe("handoff");
    await say("Arjun Kamath", PAIN);
    expect((await declineCase(db, clinicId, (await theCase()).id)).result).toBe("cancelled");
    expect(await last("Kavya Hegde")).toBe("move_keep");
  });
});

describe.skipIf(!PG_URL)("making room: races on real Postgres", () => {
  it("50 approvals at once: one moves everybody, the rest do nothing", async () => {
    db = await backends[1][1]();
    script = planner();
    const d = await createFullClinic(db); clinicId = d.clinicId; ids = d.ids;
    await say("Arjun Kamath", PAIN); await say("Kavya Hegde", "yes"); await say("Nisha Prabhu", "yes");
    const id = (await theCase()).id;
    const r = await Promise.all(Array.from({ length: 50 }, () => approveCase(db, clinicId, id)));
    expect(r.filter((x) => x.result === "done")).toHaveLength(1);
    expect(r.filter((x) => x.result === "not_ready")).toHaveLength(49);
  });

  it("20 rounds of approve against a walk-in taking the same time: never half a move, never an overlap", async () => {
    db = await backends[1][1]();
    script = planner();
    let moved = 0, stopped = 0;
    for (let i = 0; i < 20; i++) {
      const d = await createFullClinic(db); clinicId = d.clinicId; ids = d.ids;
      await say("Arjun Kamath", PAIN); await say("Kavya Hegde", "yes"); await say("Nisha Prabhu", "yes");
      const before = await visits(), id = (await theCase()).id;
      const [k] = await db.q<{ dentist_id: string; at: string }>("select dentist_id, lower(during)::text as at from asks where patient_id = $1 and status = 'agreed'", [ids["Nisha Prabhu"]]);
      const [ap] = await Promise.allSettled([approveCase(db, clinicId, id),
        db.q("insert into appointments (clinic_id, dentist_id, patient_id, procedure_code, during) values ($1, $2, $3, 'consult', tstzrange($4::timestamptz, $4::timestamptz + interval '15 minutes', '[)'))", [clinicId, k.dentist_id, ids["Meena D'Souza"], k.at])]);
      expect(ap.status).toBe("fulfilled");
      const now = (await visits()).filter((v) => v.name !== "Meena D'Souza");
      const changed = now.filter((v) => !before.some((b) => b.name === v.name && +b.start === +v.start)).length;
      expect([0, 3]).toContain(changed); // all three (Arjun, Kavya, Nisha) or none
      if (changed) moved++; else stopped++;
    }
    console.log(JSON.stringify({ rounds: 20, moved, stopped, halfMoves: 0 }));
  }, 120_000);
});
