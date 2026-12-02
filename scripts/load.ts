/**
 * npm run eval:load — throughput of the job queue on a real Postgres (DATABASE_URL), with the keyword triage
 * (so it measures Refill, not the model API). C clinics each get the demo's full story at once:
 * a cancellation, then two patients racing to say yes, then the cascade. W workers drain the shared queue.
 */
import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import { applySchema, postgresDb } from "../src/lib/db";
import { createDemoClinic } from "../src/lib/demo";
import { drain, receive } from "../src/lib/workflow";

const C = Number(process.env.CLINICS ?? 100);
const W = Number(process.env.WORKERS ?? 8);

(async () => {
  delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  const url = process.env.DATABASE_URL!;
  const db = await postgresDb(url, W * 2 + 4);
  await applySchema(db);
  await db.q("delete from clinics where demo");
  const clinics = [];
  for (let i = 0; i < C; i++) clinics.push(await createDemoClinic(db));

  const workers = async () => {
    let idle = 0;
    while (idle < 3) {
      const r = await drain(db, { budgetMs: 2000 });
      idle = r.done + r.failed === 0 ? idle + 1 : 0;
    }
  };
  const t0 = Date.now();
  await Promise.all(clinics.map((c) => receive(db, c.clinicId, c.players.priya, "nale 5 ge baralla, sorry", randomUUID())));
  await Promise.all(Array.from({ length: W }, workers));
  const t1 = Date.now();
  await Promise.all(clinics.flatMap((c) => [
    receive(db, c.clinicId, c.players.rahul, "haan done", randomUUID()),
    receive(db, c.clinicId, c.players.meena, "yes please", randomUUID()),
  ]));
  await Promise.all(Array.from({ length: W }, workers));
  const t2 = Date.now();

  const [jobs] = await db.q<{ done: number; failed: number }>("select count(*) filter (where status = 'done')::int as done, count(*) filter (where status = 'failed')::int as failed from jobs");
  const [o] = await db.q<{ filled: number; offering: number; doubles: number }>(
    `select count(*) filter (where status = 'filled')::int as filled, count(*) filter (where status = 'offering')::int as offering,
       (select count(*)::int from (select opening_id from appointments where source = 'refill' and status = 'booked' group by opening_id having count(*) > 1) x) as doubles
     from openings`);
  // latency from an inbound message to the clinic's reply to that patient
  const lat = await db.q<{ ms: number }>(
    `select extract(epoch from (select min(o.created_at) from messages o where o.patient_id = i.patient_id and o.direction = 'out' and o.created_at > i.created_at) - i.created_at) * 1000 as ms
     from messages i where i.direction = 'in'`);
  const ms = lat.map((l) => Number(l.ms)).filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  const q = (p: number) => Math.round(ms[Math.min(ms.length - 1, Math.floor(p * ms.length))]);
  const res = {
    clinics: C, workers: W, jobsDone: jobs.done, jobsFailed: jobs.failed,
    seconds: (t2 - t0) / 1000, jobsPerSec: Math.round(jobs.done / ((t2 - t0) / 1000)),
    cancelPhaseSec: (t1 - t0) / 1000, racePhaseSec: (t2 - t1) / 1000,
    openingsFilled: o.filled, openingsStillOffering: o.offering, doubleBookings: o.doubles,
    replyLatencyMs: { p50: q(0.5), p95: q(0.95), max: Math.round(ms[ms.length - 1]) },
  };
  console.log(JSON.stringify(res, null, 2));
  writeFileSync("eval/load.json", JSON.stringify(res, null, 2) + "\n");
  process.exit(0);
})();
