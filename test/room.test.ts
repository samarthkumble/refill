import { beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { applySchema, pgliteDb, postgresDb, type Db } from "../src/lib/db";
import { createFullClinic } from "../src/lib/demo";
import { cancelAppointment, drain, receive, trace } from "../src/lib/workflow";
import { approveCase, askAnyway, declineCase, deskSays } from "../src/lib/room";
import { dangerIn, needRules, readReplyRules } from "../src/lib/reader";
import { clinicState } from "../src/lib/state";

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
const theCase = async () => (await db.q<{ id: string; status: string; plan: { urgent: { start: string }; moves: { bookingId: string }[]; }; rounds: number; facts: { refused: string[] } }>("select id, status, plan, rounds, facts from cases where clinic_id = $1", [clinicId]))[0];
const asked = async () => (await db.q<{ name: string; status: string }>("select p.name, k.status from asks k join patients p on p.id = k.patient_id join cases s on s.id = k.case_id where s.clinic_id = $1 order by k.sent_at, p.name", [clinicId])).map((r) => `${r.name.split(" ")[0]} ${r.status}`);
const visits = () => db.q<{ name: string; start: Date; dentist_id: string }>("select p.name, lower(a.during) as start, a.dentist_id from appointments a join patients p on p.id = a.patient_id where a.clinic_id = $1 and a.status = 'booked' order by p.name, 2", [clinicId]);

/** Reads every note as "leave alone" except the people listed. */
const reads = (okNotes: string[] = ["Kavya", "Farhan"]): Script => (prompt, v) => {
  if (v.startsWith("need")) return { pain: /pain|hurt/.test(prompt), danger: "none", from: /after 5/.test(prompt) ? "17:00" : null, to: null, late_minutes: /late/.test(prompt) ? 20 : null, gloss: "x" };
  if (v.startsWith("notes")) return { notes: [...prompt.matchAll(/^(B\d+) \| (\w+),/gm)].map((m) => ({ booking: m[1], verdict: okNotes.includes(m[2]) ? "ask" : "leave_alone", because: "note", days: [], from: null, to: null })) };
  if (v.startsWith("move-reply")) {
    const t = /Reply: """([\s\S]*)"""/.exec(prompt)![1];
    const base = { from: null, to: null, days: [], unmet: false, danger: "none", confidence: 0.95, gloss: "x" };
    if (/after 6|after 4/.test(t)) return { ...base, answer: "conditional", from: /after 6/.test(t) ? "18:00" : "16:00", days: /tomorrow/.test(t) ? [/(\d{4}-\d{2}-\d{2}) = /g.exec(prompt.slice(prompt.indexOf(",", prompt.indexOf("Dates:"))))![1]] : [] };
    if (/discount/.test(t)) return { ...base, answer: "conditional", unmet: true };
    if (/why/.test(t)) return { ...base, answer: "question" };
    return { ...base, answer: /cancel/.test(t) ? "cancel" : /^no/.test(t) ? "no" : /yes/.test(t) ? "yes" : "other" };
  }
  return null;
};
const PAIN = "My tooth is hurting badly since last night, I could not sleep. Any time tomorrow please";

describe.each(backends)("making room on %s", (_n, open) => {
  beforeEach(async () => {
    db = await open();
    script = reads();
    const d = await createFullClinic(db);
    clinicId = d.clinicId; ids = d.ids;
  });

  it("asks two people, moves nobody until both agree and the dentist approves, then moves everyone at once", async () => {
    const before = await visits();
    await say("Arjun Kamath", PAIN);
    expect(await asked()).toEqual(["Kavya sent", "Nisha sent"]);
    expect(await last("Arjun Kamath")).toBe("urgent_ask");
    await say("Arjun Kamath", "yes please");
    expect(await last("Arjun Kamath")).toBe("urgent_wait"); // his time is not confirmed yet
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
    await say("Arjun Kamath", PAIN); await say("Arjun Kamath", "yes");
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
    script = reads([]);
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

  it("a note answer is matched even when the model repeats the whole line as its label", async () => {
    const base = reads();
    script = (p, v) => { const r = base(p, v) as { notes?: { booking: string }[] }; if (v.startsWith("notes")) r.notes!.forEach((n) => { n.booking = `${n.booking} | Someone, Cleaning`; }); return r; };
    await say("Arjun Kamath", PAIN);
    expect(await asked()).toEqual(["Kavya sent", "Nisha sent"]); // Kavya has a note, and it was read as fine to ask
  });

  it("hours the code cannot use protect the patient, and so does a second, softer answer for the same note", async () => {
    const base = reads(["Kavya", "Farhan", "Mohan"]);
    const edit = (f: (n: Record<string, unknown>[], p: string) => void): Script => (p, v) => { const r = base(p, v) as { notes?: Record<string, unknown>[] }; if (v.startsWith("notes")) f(r.notes!, p); return r; };
    const label = (p: string, who: string) => new RegExp(`^(B\\d+) \\| ${who}`, "m").exec(p)![1];
    script = edit((n, p) => { Object.assign(n.find((x) => x.booking === label(p, "Kavya"))!, { verdict: "ask", from: "half ten", to: "18:00" }); n.push({ ...n.find((x) => x.booking === label(p, "Mohan"))!, verdict: "leave_alone" }, { ...n.find((x) => x.booking === label(p, "Mohan"))!, verdict: "ask" }); });
    await say("Arjun Kamath", PAIN);
    const read = Object.fromEntries((await db.q<{ name: string; leave: boolean }>("select p.name, (a.note_read->>'leave')::boolean as leave from appointments a join patients p on p.id = a.patient_id where a.clinic_id = $1 and a.note_read is not null", [clinicId])).map((x) => [x.name.split(" ")[0], x.leave]));
    expect(read).toMatchObject({ Kavya: true, Mohan: true, Farhan: false });
  });

  it("without the model, everyday words still work: toothache is pain, and danger is danger", () => {
    for (const t of ["I have a terrible toothache", "my gums are aching", "it hurts", "it is so sore"]) expect(needRules(t).pain, t).toBe(true);
    expect(dangerIn("breathing is difficult since morning")).toBe("breathing");
    expect(dangerIn("it is hard for me to swallow")).toBe("swallowing");
    expect(dangerIn("the blood is not stopping")).toBe("bleeding");
    expect(dangerIn("there is no swelling in my neck")).toBe("none");
    expect(dangerIn("swelling is going down to my neck")).toBe("spreading_swelling");
  });

  it("without the model, a plain 'only after 5' is still understood, and nothing fuzzier is", () => {
    const f = (t: string) => { const r = readReplyRules(t); return `${r.answer} ${r.from ?? "-"} ${r.to ?? "-"}`; };
    expect(["I can only come after 5", "ok but only after 6", "after 6 pm", "can I come after 5:30 instead?", "only before 11", "Can come after 12"].map(f))
      .toEqual(["conditional 17:00 -", "conditional 18:00 -", "conditional 18:00 -", "conditional 17:30 -", "conditional - 11:00", "conditional 12:00 -"]);
    for (const t of ["not after 5", "yes, but I leave after 5", "after 5 days", "ok but only tomorrow itself, after 6", "after 25", "after 5 or maybe 6"]) expect(f(t)).toBe("other - -");
  });

  it("'only at certain times' without a time the code can use protects the patient", async () => {
    const base = reads();
    script = (p, v) => { const r = base(p, v) as { notes?: { verdict: string }[] }; if (v.startsWith("notes")) r.notes!.forEach((n) => { n.verdict = "ask_only_at_those_times"; }); return r; };
    await say("Arjun Kamath", PAIN);
    const noted = await db.q<{ note: string }>("select a.note from asks k join appointments a on a.id = k.appointment_id join cases s on s.id = k.case_id where s.clinic_id = $1", [clinicId]);
    expect(noted.every((x) => x.note === "")).toBe(true);
  });

  it("a note that states hours is kept as hours: they are asked, but only for a time inside them", async () => {
    const base = reads([]);
    script = (p, v) => { const r = base(p, v) as { notes?: { booking: string; verdict: string; from: string | null }[] }; if (v.startsWith("notes")) for (const n of r.notes!) if (new RegExp(`^${n.booking} \\| Kavya`, "m").test(p)) Object.assign(n, { verdict: "ask_only_at_those_times", from: "17:00" }); return r; };
    await say("Arjun Kamath", PAIN);
    const [k] = await db.q<{ s: Date }>("select lower(k.during) as s from asks k where k.patient_id = $1", [ids["Kavya Hegde"]]);
    if (k) expect(Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", hourCycle: "h23" }).format(k.s))).toBeGreaterThanOrEqual(17);
    const [a] = await db.q<{ r: { leave: boolean; limits: { from: string }[] } }>("select note_read as r from appointments where patient_id = $1", [ids["Kavya Hegde"]]);
    expect(a.r).toMatchObject({ leave: false, limits: [{ from: "17:00" }] });
  });

  it("notes the model did not answer for protect their patient", async () => {
    const base = reads();
    script = (p, v) => v.startsWith("notes") ? { notes: [] } : base(p, v);
    await say("Arjun Kamath", PAIN);
    const noted = await db.q<{ note: string }>("select a.note from asks k join appointments a on a.id = k.appointment_id join cases s on s.id = k.case_id where s.clinic_id = $1", [clinicId]);
    expect(noted.length).toBeGreaterThan(0);
    expect(noted.every((x) => x.note === "")).toBe(true);
  });

  it("the patient in pain is asked too: 'only after 5 pm' is respected, and another time is found if it does not suit", async () => {
    await say("Rahul Verma", "my tooth hurts a lot, but I can only come after 5 pm");
    const hour = async () => Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", hourCycle: "h23" }).format((await db.q<{ s: Date }>("select consent_start as s from cases where clinic_id = $1", [clinicId]))[0].s));
    expect(await hour()).toBeGreaterThanOrEqual(17);
    expect(await last("Rahul Verma")).toBe("urgent_ask");
    const first = (await theCase()).plan.urgent.start;
    await say("Rahul Verma", "no that does not work");
    expect((await theCase()).plan.urgent.start).not.toBe(first);
  });

  it("nothing is approved until the patient in pain has said yes, and their old visit stays until then", async () => {
    await say("Arjun Kamath", PAIN);
    await say("Kavya Hegde", "yes"); await say("Nisha Prabhu", "yes");
    expect((await theCase()).status).toBe("asking");
    expect((await approveCase(db, clinicId, (await theCase()).id)).result).toBe("not_ready");
    await say("Arjun Kamath", "yes");
    expect((await theCase()).status).toBe("approval");
  });

  it("someone we asked who describes an emergency is sent to hospital, not asked again, even if the model misses it", async () => {
    await say("Arjun Kamath", PAIN);
    await say("Kavya Hegde", "sorry I cannot swallow since morning");
    expect(await last("Kavya Hegde")).toBe("emergency");
    expect(await asked()).toContain("Kavya declined");
  });

  it("a no is remembered: a second urgent patient does not lead to the same person being asked again", async () => {
    script = reads([]);
    await say("Arjun Kamath", PAIN);
    await say("Nisha Prabhu", "no");
    await declineCase(db, clinicId, (await theCase()).id);
    await say("Meena D'Souza", "my tooth hurts so much, please tomorrow");
    await drain(db, { clinicId });
    const again = await db.q("select 1 from asks where patient_id = $1", [ids["Nisha Prabhu"]]);
    expect(again).toHaveLength(1);
  });

  it("the visit we made room for is never moved for the next urgent patient", async () => {
    await say("Arjun Kamath", PAIN); await say("Arjun Kamath", "yes"); await say("Kavya Hegde", "yes"); await say("Nisha Prabhu", "yes");
    await approveCase(db, clinicId, (await theCase()).id);
    const [a] = await db.q<{ urgent: boolean }>("select urgent from appointments where patient_id = $1 and status = 'booked'", [ids["Arjun Kamath"]]);
    expect(a.urgent).toBe(true);
  });

  it("in quiet hours nobody is messaged except the patient who wrote", async () => {
    await db.q("update clinics set quiet_from = '00:00', quiet_to = '23:59' where id = $1", [clinicId]);
    await say("Arjun Kamath", PAIN);
    expect(await last("Arjun Kamath")).toBe("urgent_night");
    expect(await asked()).toEqual([]);
  });

  it("we never tell the people we ask what is wrong with the other patient", async () => {
    await say("Arjun Kamath", PAIN);
    const out = await db.q<{ body: string }>("select body from messages where clinic_id = $1 and direction = 'out' and patient_id <> $2", [clinicId, ids["Arjun Kamath"]]);
    expect(out.length).toBeGreaterThan(0);
    for (const m of out) expect(m.body).not.toMatch(/pain|Arjun|root canal|tooth|ನೋವ/i);
  });

  it("a protected patient stays protected when the model gives no reason", async () => {
    const base = reads();
    script = (p, v) => { const r = base(p, v) as { notes?: { because: string }[] }; if (v.startsWith("notes")) r.notes!.forEach((n) => { n.because = ""; }); return r; };
    await say("Arjun Kamath", PAIN);
    expect(await asked()).toEqual(["Kavya sent", "Nisha sent"]);
  });

  it("danger words come first in any message, and 'no trouble breathing' is not one", async () => {
    await say("Priya Nayak", "cancel my visit, I cannot breathe");
    expect(await last("Priya Nayak")).toBe("emergency");
    expect((await visits()).some((v) => v.name === "Priya Nayak")).toBe(true); // and nothing was cancelled
    await say("Meena D'Souza", "usiradoke aagtilla");
    expect(await last("Meena D'Souza")).toBe("emergency");
    await say("Arjun Kamath", "tooth pain, but no trouble breathing");
    expect(await last("Arjun Kamath")).toBe("urgent_ask");
  });

  it("what someone told us once is remembered for the next urgent patient", async () => {
    await say("Arjun Kamath", PAIN);
    await say("Nisha Prabhu", "ok but after 6");
    await declineCase(db, clinicId, (await theCase()).id);
    const [a] = await db.q<{ told: { from: string }[] }>("select told from appointments where patient_id = $1 and status = 'booked'", [ids["Nisha Prabhu"]]);
    expect(a.told[0].from).toBe("18:00");
  });

  it("in quiet hours a time that is simply free is still offered", async () => {
    await db.q("update appointments set status = 'cancelled' where patient_id = $1", [ids["Shreya Rao"]]);
    await db.q("update clinics set quiet_from = '00:00', quiet_to = '23:59' where id = $1", [clinicId]);
    await say("Arjun Kamath", PAIN);
    expect(await last("Arjun Kamath")).toBe("urgent_free");
  });

  it("a change of mind before the dentist approves is respected", async () => {
    await say("Arjun Kamath", PAIN); await say("Arjun Kamath", "yes");
    await say("Kavya Hegde", "yes"); await say("Nisha Prabhu", "yes");
    expect((await theCase()).status).toBe("approval");
    await say("Nisha Prabhu", "no wait, I cannot");
    expect((await theCase()).status).not.toBe("approval");
    expect(await asked()).toContain("Nisha declined");
  });

  it("if a promised time is taken before approval, nothing moves and it plans again", async () => {
    await say("Arjun Kamath", PAIN); await say("Arjun Kamath", "yes");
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
    expect(await last("Arjun Kamath")).toBe("urgent_free");
    await say("Arjun Kamath", "yes");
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
      const notes = await db.q<{ note: string }>("select note from appointments where id = any($1::uuid[])", [s.plan.moves.map((m) => m.bookingId)]);
      expect(notes.every((n) => n.note === "")).toBe(true);
      // and the clinic's screen says so: everybody with a note is shown as left alone, with the reason
      const seen = (await clinicState(db, clinicId)).appointments.filter((x) => x.note);
      expect(seen.length).toBeGreaterThan(3);
      expect(seen.every((x) => x.leave === "the AI could not read the note")).toBe(true);
    }
  });

  it("danger signs go to a hospital and a person, never into scheduling", async () => {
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

  describe("a clinic that keeps a slot for emergencies", () => {
    const hhmm = (d: Date) => new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);
    const code = async () => (await db.q<{ procedure_code: string }>("select procedure_code from cases where clinic_id = $1", [clinicId]))[0].procedure_code;
    const keptTaken = async () => (await db.q<{ name: string; code: string }>(
      `select p.name, a.procedure_code as code from appointments a join patients p on p.id = a.patient_id join emergency_slots e on e.dentist_id = a.dentist_id
       where a.clinic_id = $1 and a.status = 'booked' and (lower(a.during) at time zone 'Asia/Kolkata')::time < e.at::time + e.minutes * interval '1 minute'
         and (upper(a.during) at time zone 'Asia/Kolkata')::time > e.at::time`, [clinicId])).map((r) => `${r.name.split(" ")[0]} ${r.code}`);
    beforeEach(async () => {
      const d = await createFullClinic(db, { emergency: true });
      clinicId = d.clinicId; ids = d.ids;
    });

    it("uses it first: nobody is asked to move, the dentist still decides, and the treatment stays on the waitlist", async () => {
      const before = await visits();
      await say("Arjun Kamath", PAIN);
      expect(await last("Arjun Kamath")).toBe("urgent_slot");
      expect(await asked()).toEqual([]);
      expect(hhmm(new Date((await theCase()).plan.urgent.start))).toBe("10:00");
      await say("Arjun Kamath", "yes");
      expect((await theCase()).status).toBe("approval");
      expect(await visits()).toEqual(before);
      expect((await approveCase(db, clinicId, (await theCase()).id)).result).toBe("done");
      expect(await keptTaken()).toEqual(["Arjun emergency"]);
      expect(await visits()).toHaveLength(before.length + 1);
      const [w] = await db.q<{ status: string }>("select status from waitlist where patient_id = $1", [ids["Arjun Kamath"]]);
      expect(w.status).not.toBe("booked");
    });

    it("when that time does not suit, it makes room as usual, for the full treatment, and moves nobody into the kept slot", async () => {
      await say("Arjun Kamath", PAIN);
      await say("Arjun Kamath", "no");
      expect(await code()).toBe("rct");
      expect(await last("Arjun Kamath")).toBe("urgent_ask");
      for (let i = 0; i < 12 && (await theCase()).status === "asking"; i++) {
        await say("Arjun Kamath", "yes");
        for (const x of (await asked()).filter((y) => y.endsWith("sent"))) await say(Object.keys(ids).find((k) => k.startsWith(x.split(" ")[0]))!, "yes");
      }
      expect((await theCase()).status).toBe("approval");
      expect((await approveCase(db, clinicId, (await theCase()).id)).result).toBe("done");
      expect(await keptTaken()).toEqual([]);
    });

    it("a second patient in pain is not offered the slot that is already on offer", async () => {
      await say("Arjun Kamath", PAIN);
      await say("Lucía García", PAIN);
      const r = await db.q<{ d: string; t: Date }>("select consent_dentist as d, consent_start as t from cases where clinic_id = $1 and consent <> 'none'", [clinicId]);
      expect(new Set(r.map((x) => `${x.d} ${+x.t}`)).size).toBe(r.length);
      expect((await db.q("select 1 from cases where clinic_id = $1 and procedure_code = 'emergency'", [clinicId])).length).toBe(1);
    });

    it("when the first patient turns the slot down, the second one in pain gets it instead of moving people", async () => {
      await say("Arjun Kamath", PAIN); await say("Lucía García", PAIN);
      await say("Arjun Kamath", "no");
      const r = await db.q<{ name: string; code: string }>("select p.name, s.procedure_code as code from cases s join patients p on p.id = s.patient_id where s.clinic_id = $1 order by p.name", [clinicId]);
      expect(r.map((x) => `${x.name.split(" ")[0]} ${x.code === "emergency"}`)).toEqual(["Arjun false", "Lucía true"]);
      expect(await last("Lucía García")).toBe("urgent_slot");
    });

    it("a waitlist patient cannot haggle an ordinary visit into the kept slot", async () => {
      const [a] = await db.q<{ id: string }>("select a.id from appointments a join patients p on p.id = a.patient_id where a.clinic_id = $1 and p.name = 'Asha Kamath' and a.status = 'booked'", [clinicId]);
      await cancelAppointment(db, clinicId, a.id); await drain(db, { clinicId });
      const [f] = await db.q<{ pid: string }>("select patient_id as pid from offers f join openings o on o.id = f.opening_id where o.clinic_id = $1 and f.status = 'sent' and f.patient_id = $2", [clinicId, ids["Arjun Kamath"]]);
      expect(f).toBeTruthy();
      await say("Arjun Kamath", "can I come at 9:15 am instead?");
      expect(await last("Arjun Kamath")).toBe("counter_no");
      await say("Arjun Kamath", "yes");
      expect(await keptTaken()).toEqual([]);
    });

    it("if the patient cancels, the slot stays free for emergencies and is not offered to the waitlist", async () => {
      await say("Arjun Kamath", PAIN); await say("Arjun Kamath", "yes");
      await approveCase(db, clinicId, (await theCase()).id);
      const [a] = await db.q<{ id: string }>("select id from appointments where clinic_id = $1 and procedure_code = 'emergency' and status = 'booked'", [clinicId]);
      await cancelAppointment(db, clinicId, a.id); await drain(db, { clinicId });
      expect(await db.q("select 1 from openings where clinic_id = $1", [clinicId])).toEqual([]);
      const st = (await clinicState(db, clinicId))!;
      expect(st.kept).toHaveLength(1);
      expect(st.cases[0].gone).toBe(true); // the screen must not go on saying "will be seen"
    });
  });

  it("every danger sign stays on the screen until someone has called that patient", async () => {
    await say("Kavya Hegde", "I cannot breathe"); await say("Arjun Kamath", "I cannot swallow");
    const names = async () => (await clinicState(db, clinicId))!.alarms.map((a) => `${a.patient} ${a.sign}`);
    expect(await names()).toEqual(["Kavya breathing", "Arjun swallowing"]);
    const [a] = (await clinicState(db, clinicId))!.alarms;
    await trace(db, { clinicId, actor: "receptionist", kind: "called", summary: "called", data: { patientId: ids["Kavya Hegde"], upTo: a.id } });
    expect(await names()).toEqual(["Arjun swallowing"]);
    await say("Kavya Hegde", "I cannot breathe"); // it happens again
    expect(await names()).toEqual(["Arjun swallowing", "Kavya breathing"]);
  });

  describe("the front desk corrects the AI", () => {
    const visitOf = async (name: string) => (await db.q<{ id: string }>("select id from appointments where patient_id = $1 and status = 'booked'", [ids[name]]))[0].id;

    it("'do not ask' takes the question back, plans without them, and is remembered", async () => {
      await say("Arjun Kamath", PAIN); await say("Arjun Kamath", "yes"); await say("Kavya Hegde", "yes");
      await deskSays(db, clinicId, await visitOf("Kavya Hegde"), false); await drain(db, { clinicId });
      expect(await last("Kavya Hegde")).toBe("move_keep");
      expect((await asked()).filter((x) => x.startsWith("Kavya"))).toEqual(["Kavya withdrawn"]);
      const s = await theCase();
      expect(s.plan?.moves.map((m) => m.bookingId) ?? []).not.toContain(await visitOf("Kavya Hegde"));
      const a = (await clinicState(db, clinicId))!.appointments.find((x) => x.patient === "Kavya Hegde")!;
      expect(a.leave).toBe("The front desk said so"); expect(a.desk).toBe(true);
    });

    it("'do not ask' also works after everyone agreed and before the dentist approves", async () => {
      const before = await visits();
      await say("Arjun Kamath", PAIN); await say("Arjun Kamath", "yes"); await say("Kavya Hegde", "yes"); await say("Nisha Prabhu", "yes");
      const id = (await theCase()).id;
      await deskSays(db, clinicId, await visitOf("Nisha Prabhu"), false);
      expect((await approveCase(db, clinicId, id)).result).toBe("not_ready");
      await drain(db, { clinicId });
      expect((await asked()).filter((x) => x.startsWith("Nisha"))).toEqual(["Nisha withdrawn"]);
      expect(await visits()).toEqual(before);
    });

    it("'fine to ask' opens up someone the AI left alone, and does not disturb people already answering", async () => {
      await say("Arjun Kamath", PAIN);
      const names = await asked();
      const left = (await clinicState(db, clinicId))!.appointments.find((x) => x.leave && x.status === "booked")!;
      await deskSays(db, clinicId, left.id, true); await drain(db, { clinicId });
      expect(await asked()).toEqual(names);
      expect((await clinicState(db, clinicId))!.appointments.find((x) => x.id === left.id)!.leave).toBeNull();
    });

    it("when the notes leave no way, the front desk is asked, and 'ask anyway' picks the case up again", async () => {
      script = reads([]); // every note says: leave alone
      await say("Arjun Kamath", PAIN + ". I can only come after 5");
      for (let i = 0; i < 12 && (await theCase()).status === "asking"; i++) {
        const open = (await asked()).filter((x) => x.endsWith("sent")).map((x) => x.split(" ")[0]);
        if (!open.length) await say("Arjun Kamath", "yes");
        for (const x of open) await say(Object.keys(ids).find((k) => k.startsWith(x))!, "no");
      }
      const k = (await clinicState(db, clinicId))!.cases[0];
      expect(k.status).toBe("failed");
      expect(k.code).toBe("rct");
      expect(k.lastResort!.length).toBeGreaterThan(0);
      const before = await visits();
      expect((await askAnyway(db, clinicId, k.id)).result).toBe("asking");
      expect((await askAnyway(db, clinicId, k.id)).result).toBe("closed"); // a second click does nothing
      await drain(db, { clinicId });
      expect((await theCase()).status).toBe("asking");
      expect(await asked()).toEqual(expect.arrayContaining(k.lastResort!.map((x) => `${x.name} sent`)));
      expect(await visits()).toEqual(before); // asking is not moving
      const other = await createFullClinic(db);
      await expect(askAnyway(db, other.clinicId, k.id)).rejects.toThrow("not found");
    });

    it("'ask anyway' never uses an old yes, and never books someone twice", async () => {
      script = reads([]);
      const stop = async () => {
        await say("Arjun Kamath", PAIN);
        for (let i = 0; i < 14 && (await theCase()).status === "asking"; i++) {
          const open = (await asked()).filter((x) => x.endsWith("sent")).map((x) => x.split(" ")[0]);
          if (i === 0) await say("Arjun Kamath", "yes");
          for (const x of open) await say(Object.keys(ids).find((k) => k.startsWith(x))!, "no");
        }
        const k = (await clinicState(db, clinicId))!.cases[0];
        expect(k.status).toBe("failed"); expect(k.lastResort).toBeTruthy();
        return k;
      };
      let k = await stop();
      await askAnyway(db, clinicId, k.id); await drain(db, { clinicId });
      expect((await clinicState(db, clinicId))!.cases[0].consent).toBe("asked"); // his earlier yes was for another plan
      // he writes again after the search stopped: the front desk sees it beside the button, and he is asked again anyway
      let d = await createFullClinic(db); clinicId = d.clinicId; ids = d.ids;
      k = await stop();
      await say("Arjun Kamath", "No, forget it");
      expect((await clinicState(db, clinicId))!.cases[0].wroteAfter).toBe("No, forget it");
      // danger: from here on a person calls, no search
      await say("Arjun Kamath", "I cannot breathe");
      expect((await askAnyway(db, clinicId, k.id)).result).toBe("closed");
      // he was booked some other way meanwhile
      d = await createFullClinic(db); clinicId = d.clinicId; ids = d.ids;
      k = await stop();
      await db.q("update appointments set patient_id = $1 where id = (select a.id from appointments a join patients p on p.id = a.patient_id where a.clinic_id = $2 and p.name = 'Asha Kamath' and a.status = 'booked')", [ids["Arjun Kamath"], clinicId]);
      const now = (await clinicState(db, clinicId))!.cases[0];
      expect(now.lastResort).toBeNull(); expect(now.visitAt).toBeTruthy();
      await expect(askAnyway(db, clinicId, k.id)).rejects.toThrow("already");
    });

    it("someone the front desk ruled out is not suggested again as the last way", async () => {
      script = reads([]);
      const all = (await clinicState(db, clinicId))!.appointments.filter((a) => a.status === "booked");
      for (const a of all) await deskSays(db, clinicId, a.id, false);
      await say("Arjun Kamath", PAIN); await say("Arjun Kamath", "I cannot, only after 5");
      const k = (await clinicState(db, clinicId))!.cases[0];
      expect(k.status).toBe("failed"); expect(k.lastResort).toBeNull();
    });

    it("it cannot reach another clinic's visits", async () => {
      const mine = await visitOf("Kavya Hegde");
      const other = await createFullClinic(db);
      await expect(deskSays(db, other.clinicId, mine, false)).rejects.toThrow("not found");
    });
  });
});

describe.skipIf(!PG_URL)("making room: races on real Postgres", () => {
  it("50 approvals at once: one moves everybody, the rest do nothing", async () => {
    db = await backends[1][1]();
    script = reads();
    const d = await createFullClinic(db); clinicId = d.clinicId; ids = d.ids;
    await say("Arjun Kamath", PAIN); await say("Arjun Kamath", "yes"); await say("Kavya Hegde", "yes"); await say("Nisha Prabhu", "yes");
    const id = (await theCase()).id;
    const r = await Promise.all(Array.from({ length: 50 }, () => approveCase(db, clinicId, id)));
    expect(r.filter((x) => x.result === "done")).toHaveLength(1);
    expect(r.filter((x) => x.result === "not_ready")).toHaveLength(49);
  });

  it("20 rounds of approve against a walk-in taking the same time: never half a move, never an overlap", async () => {
    db = await backends[1][1]();
    script = reads();
    let moved = 0, stopped = 0;
    for (let i = 0; i < 20; i++) {
      const d = await createFullClinic(db); clinicId = d.clinicId; ids = d.ids;
      await say("Arjun Kamath", PAIN); await say("Arjun Kamath", "yes"); await say("Kavya Hegde", "yes"); await say("Nisha Prabhu", "yes");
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
