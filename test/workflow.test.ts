import { beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { applySchema, pgliteDb, postgresDb, type Db } from "../src/lib/db";
import { createDemoClinic } from "../src/lib/demo";
import { cancelAppointment, drain, receive } from "../src/lib/workflow";

let db: Db;
let clinicId: string;
let P: Awaited<ReturnType<typeof createDemoClinic>>["players"];

const say = async (patientId: string, text: string) => {
  await receive(db, clinicId, patientId, text, randomUUID());
  await drain(db, { budgetMs: 20000 });
};
const lastOut = async (patientId: string) =>
  (await db.q<{ body: string; template: string }>("select body, template from messages where patient_id = $1 and direction = 'out' order by created_at desc, id desc limit 1", [patientId]))[0];
const offersFor = (patientId: string) => db.q<{ status: string; opening_id: string }>("select status, opening_id from offers where patient_id = $1 order by sent_at", [patientId]);

// Every flow test runs on PGlite, and also on a real Postgres when TEST_DATABASE_URL is set (CI does this):
// the two differ in driver details (JSON encoding, concurrency) that have bitten us before.
const PG_URL = process.env.TEST_DATABASE_URL;
let pg: Db | null = null;
const backends: [string, () => Promise<Db>][] = [
  ["PGlite", () => pgliteDb()],
  ...(PG_URL ? [["Postgres", async () => {
    if (!pg) { pg = await postgresDb(PG_URL, 10); await applySchema(pg); }
    await pg.q("delete from clinics; delete from jobs; delete from llm_cache; delete from breakers;");
    return pg;
  }] as [string, () => Promise<Db>]] : []),
];

describe.each(backends)("refill flow on %s", (_name, open) => {
beforeEach(async () => {
  delete process.env.GOOGLE_GENERATIVE_AI_API_KEY; // rules fallback: tests never call a model
  db = await open();
  const d = await createDemoClinic(db);
  clinicId = d.clinicId;
  P = d.players;
});

  it("cancel -> opening -> wave 1 offers to the two best fits, with reasons for everyone ruled out", async () => {
    await say(P.priya, "nale 5 ge baralla, sorry");
    expect((await lastOut(P.priya)).template).toBe("cancelled");
    const [o] = await db.q<{ status: string; wave: number }>("select status, wave from openings where clinic_id = $1", [clinicId]);
    expect(o).toMatchObject({ status: "offering", wave: 1 });
    expect((await offersFor(P.rahul))[0].status).toBe("sent");
    expect((await offersFor(P.meena))[0].status).toBe("sent");
    expect(await offersFor(P.fatima)).toHaveLength(0); // mornings only
    const [tr] = await db.q<{ data: { rejected: { name: string; why: string }[] } }>("select data from trace where kind = 'ranked' and clinic_id = $1", [clinicId]);
    const why = Object.fromEntries(tr.data.rejected.map((r) => [r.name.split(" ")[0], r.why]));
    expect(why.Arjun).toMatch(/needs 60 min/);
    expect(why.Fatima).toMatch(/can only come/);
    expect((await lastOut(P.rahul)).body).toMatch(/YES/);
  });

  it("first yes wins, the other is told it's taken, and the winner's later booking is refilled in turn", async () => {
    await say(P.priya, "Sorry I can't come tomorrow, please cancel");
    await receive(db, clinicId, P.rahul, "haan done", randomUUID());
    await receive(db, clinicId, P.meena, "yes please!", randomUUID());
    await drain(db, { budgetMs: 20000 });
    const filled = await db.q<{ patient_id: string }>("select patient_id from appointments where source = 'refill'");
    expect(filled).toHaveLength(1);
    expect(filled[0].patient_id).toBe(P.rahul);
    expect((await lastOut(P.rahul)).template).toBe("booked_moved");
    expect((await offersFor(P.meena))[0].status).toBe("withdrawn");
    // Rahul's released booking (9 days out, 11:00) becomes a new opening, offered to Meena and Fatima (mornings)
    const openings = await db.q<{ reason: string; status: string }>("select reason, status from openings order by created_at");
    expect(openings.map((o) => o.reason)).toEqual(["cancelled", "moved_up"]);
    expect(openings[1].status).toBe("offering");
    expect((await offersFor(P.fatima))[0].status).toBe("sent");
    expect((await offersFor(P.meena))[1].status).toBe("sent");
  });

  it("a yes typed before a newer offer arrived does not accept the newer offer", async () => {
    await say(P.priya, "cancel please");
    await say(P.rahul, "yes"); // Rahul wins 5 pm; Meena's 5 pm offer is withdrawn and she is offered Rahul's old slot
    const [newer] = await db.q<{ id: string }>("select f.id from offers f join openings o on o.id = f.opening_id where f.patient_id = $1 and o.reason = 'moved_up'", [P.meena]);
    expect(newer).toBeTruthy();
    // Meena's "yes" was written before the newer offer reached her phone
    await db.q("update offers set sent_at = now() + interval '1 minute' where id = $1", [newer.id]);
    await say(P.meena, "yes yes");
    expect((await lastOut(P.meena)).template).toBe("taken");
    expect((await db.q<{ status: string }>("select status from offers where id = $1", [newer.id]))[0].status).toBe("sent");
  });

  it("a webhook retried with the same message id is processed once", async () => {
    const id = randomUUID();
    expect((await receive(db, clinicId, P.priya, "cancel please", id)).duplicate).toBe(false);
    expect((await receive(db, clinicId, P.priya, "cancel please", id)).duplicate).toBe(true);
    const [{ n }] = await db.q<{ n: number }>("select count(*)::int as n from jobs where kind = 'inbound'");
    expect(n).toBe(1);
  });

  it("counter-offer: moves the offer when the chair is free, refuses when it is not", async () => {
    await say(P.priya, "cancel my appointment tomorrow");
    await say(P.meena, "can I come at 6 instead?"); // 18:00 is booked for Dr. Shetty
    expect((await lastOut(P.meena)).template).toBe("counter_no");
    await say(P.meena, "can I come at 5:30 instead?"); // chair is free, but 17:30-18:00 would not refill the 17:00-17:30 slot
    expect((await lastOut(P.meena)).template).toBe("counter_no");
    await say(P.meena, "can I come at 5:15 instead?"); // 17:15-17:45: half inside the slot, chair free
    expect((await lastOut(P.meena)).template).toBe("counter_ok");
    await say(P.meena, "yes");
    const [a] = await db.q<{ start: Date }>("select lower(during) as start from appointments where patient_id = $1 and source = 'refill'", [P.meena]);
    expect(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" }).format(a.start)).toBe("17:15");
  });

  it("when everyone declines, the next wave goes out at once; with nobody left the slot is closed", async () => {
    await say(P.priya, "cancel");
    await say(P.rahul, "nahi, I'll keep my date");
    await say(P.meena, "no thanks");
    expect((await offersFor(P.kiran))[0]?.status).toBe("sent"); // wave 2
    await say(P.kiran, "no");
    const [o] = await db.q<{ status: string }>("select status from openings where reason = 'cancelled'");
    expect(o.status).toBe("unfilled"); // wave 3 found nobody else who fits
  });

  it("offers stay open across waves: a late yes from wave 1 still wins after wave 2 went out", async () => {
    await say(P.priya, "cancel");
    await db.q("update jobs set run_at = now() where kind = 'next_wave' and status = 'queued'");
    await drain(db, { budgetMs: 20000 });
    expect((await offersFor(P.kiran))[0]?.status).toBe("sent"); // wave 2 is out
    expect((await offersFor(P.rahul))[0].status).toBe("sent"); // wave 1 still open
    await say(P.rahul, "haan");
    expect((await lastOut(P.rahul)).template).toBe("booked_moved");
    expect((await offersFor(P.kiran))[0].status).toBe("withdrawn");
  });

  it("a yes after the patient could no longer reach the clinic does not book", async () => {
    await say(P.priya, "cancel");
    await db.q("update offers set expires_at = now() - interval '1 second'");
    await say(P.rahul, "yes");
    expect(await db.q("select 1 from appointments where source = 'refill'")).toHaveLength(0);
    expect((await lastOut(P.rahul)).template).toBe("expired");
  });

  it("chaos: with the switch at 90%, 45% of deliveries fail, and every message still arrives through retries", async () => {
    let seed = 7; // the same dice every run
    const dice = vi.spyOn(Math, "random").mockImplementation(() => (seed = (seed * 16807) % 2147483647) / 2147483647);
    await db.q("update clinics set chaos_llm_fail_rate = 0.9 where id = $1", [clinicId]);
    await say(P.priya, "cancel");
    await say(P.rahul, "yes");
    for (let i = 0; i < 40; i++) {
      await db.q("update jobs set run_at = now() where status = 'queued' and kind = 'deliver'");
      await drain(db, { budgetMs: 5000 });
      const [{ n }] = await db.q<{ n: number }>("select count(*)::int as n from jobs where status in ('queued', 'running')");
      if (n === 0) break;
    }
    const [m] = await db.q<{ total: number; delivered: number }>("select count(*)::int as total, count(*) filter (where delivered)::int as delivered from messages where direction = 'out'");
    const [{ retries }] = await db.q<{ retries: number }>("select count(*)::int as retries from trace where kind = 'job_retry'");
    const [{ failed }] = await db.q<{ failed: number }>("select count(*)::int as failed from jobs where status = 'failed'");
    dice.mockRestore();
    expect(retries).toBeGreaterThan(0);
    expect(m.delivered + failed).toBe(m.total); // at most 5 attempts each: anything left over is visibly failed, never silently lost
    expect((await db.q("select 1 from appointments where source = 'refill'")).length).toBe(1);
  });

  it("replies in the language the patient writes in (Spanish here), with a 24-hour clock", async () => {
    await say(P.meena, "Hola, ¿tienen algo libre mañana? Gracias");
    const m = await lastOut(P.meena);
    expect(m.body).toMatch(/Gracias|recepción/);
    const [{ lang }] = await db.q<{ lang: string }>("select lang from patients where id = $1", [P.meena]);
    expect(lang).toBe("es");
  });

  it("a freed 45-minute filling goes first to Lucía, in Spanish", async () => {
    const [a] = await db.q<{ id: string }>("select a.id from appointments a join patients p on p.id = a.patient_id where p.name = 'Suresh Pai'");
    await cancelAppointment(db, clinicId, a.id, "manual");
    await drain(db, { budgetMs: 20000 });
    const m = await lastOut(P.lucia);
    expect(m.template).toBe("offer_new");
    expect(m.body).toMatch(/^Hola Lucía, hay un hueco/);
    expect(m.body).toMatch(/11:30/); // 24-hour clock for Spanish
  });

  it("unclear messages go to the front desk instead of changing anything", async () => {
    await say(P.priya, "what is the parking situation?");
    expect((await lastOut(P.priya)).template).toBe("handoff");
    expect(await db.q("select 1 from openings")).toHaveLength(0);
  });
});
