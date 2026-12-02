import { describe, expect, it } from "vitest";
import { applySchema, postgresDb } from "../src/lib/db";
import { createDemoClinic } from "../src/lib/demo";
import { claimOffer } from "../src/lib/workflow";

/**
 * Real concurrency needs a real Postgres with many connections (PGlite is single-connection).
 * Run with TEST_DATABASE_URL=postgres://... ; CI starts a Postgres service for this.
 */
const URL = process.env.TEST_DATABASE_URL;
const N = Number(process.env.RACE_N ?? 200);

describe.skipIf(!URL)("races on real Postgres", () => {
  it(`${N} patients say yes to the same slot at the same moment: exactly one is booked`, async () => {
    const db = await postgresDb(URL!, 50);
    await applySchema(db);
    const { clinicId } = await createDemoClinic(db);
    const [d] = await db.q<{ id: string }>("select id from dentists where clinic_id = $1 limit 1", [clinicId]);
    const start = new Date(Date.now() + 3 * 86_400_000);
    const end = new Date(start.getTime() + 30 * 60_000);
    const range = [start.toISOString(), end.toISOString()];
    const [o] = await db.q<{ id: string }>(
      `insert into openings (clinic_id, dentist_id, during, reason, status, wave) values ($1, $2, tstzrange($3, $4, '[)'), 'manual', 'offering', 1) returning id`,
      [clinicId, d.id, ...range]);
    const offerIds: string[] = [];
    for (let i = 0; i < N; i++) {
      const [p] = await db.q<{ id: string }>("insert into patients (clinic_id, name, phone, lang) values ($1, $2, $3, 'en') returning id", [clinicId, `Racer ${i}`, `+91 7${String(i).padStart(9, "0")}`]);
      const [w] = await db.q<{ id: string }>("insert into waitlist (clinic_id, patient_id, procedure_code) values ($1, $2, 'cleaning') returning id", [clinicId, p.id]);
      const [f] = await db.q<{ id: string }>(
        `insert into offers (opening_id, waitlist_id, patient_id, procedure_code, during, wave, rank, score, expires_at)
         values ($1, $2, $3, 'cleaning', tstzrange($4, $5, '[)'), 1, $6, 0, now() + interval '10 minutes') returning id`,
        [o.id, w.id, p.id, ...range, i + 1]);
      offerIds.push(f.id);
    }
    const t0 = Date.now();
    const results = await Promise.allSettled(offerIds.map((id) => claimOffer(db, id)));
    const ms = Date.now() - t0;
    const booked = results.filter((r) => r.status === "fulfilled" && r.value.result === "booked").length;
    const errors = results.filter((r) => r.status === "rejected").length;
    const [{ n }] = await db.q<{ n: number }>("select count(*)::int as n from appointments where opening_id = $1 and status = 'booked'", [o.id]);
    const statuses = await db.q<{ status: string; n: number }>("select status, count(*)::int as n from offers where opening_id = $1 group by status", [o.id]);
    console.log(JSON.stringify({ race: N, booked, appointments: n, errors, ms, statuses }));
    expect(booked).toBe(1);
    expect(n).toBe(1);
    expect(errors).toBe(0);
    await (db as unknown as { end: () => Promise<void> }).end();
  });

  it(`${N} raw inserts of overlapping bookings for one dentist: the exclusion constraint lets one through`, async () => {
    const db = await postgresDb(URL!, 50);
    const { clinicId } = await createDemoClinic(db);
    const [d] = await db.q<{ id: string }>("select id from dentists where clinic_id = $1 limit 1", [clinicId]);
    const base = Date.now() + 5 * 86_400_000;
    const pats: string[] = [];
    for (let i = 0; i < N; i++) {
      const [p] = await db.q<{ id: string }>("insert into patients (clinic_id, name, phone, lang) values ($1, $2, $3, 'en') returning id", [clinicId, `Raw ${i}`, `+91 8${String(i).padStart(9, "0")}`]);
      pats.push(p.id);
    }
    // each booking starts at a slightly different minute, all overlapping the first
    const results = await Promise.allSettled(pats.map((pid, i) => db.q(
      `insert into appointments (clinic_id, dentist_id, patient_id, procedure_code, during) values ($1, $2, $3, 'cleaning', tstzrange($4, $5, '[)'))`,
      [clinicId, d.id, pid, new Date(base + (i % 20) * 60_000).toISOString(), new Date(base + (i % 20) * 60_000 + 30 * 60_000).toISOString()])));
    const ok = results.filter((r) => r.status === "fulfilled").length;
    const rejected = results.filter((r) => r.status === "rejected" && /exclusion|conflicting key/i.test(String((r as PromiseRejectedResult).reason))).length;
    const other = results.filter((r) => r.status === "rejected" && !/exclusion|conflicting key/i.test(String((r as PromiseRejectedResult).reason))).map((r) => String((r as PromiseRejectedResult).reason).slice(0, 120));
    console.log(JSON.stringify({ rawInserts: N, accepted: ok, rejectedByConstraint: rejected, otherErrors: [...new Set(other)] }));
    // Under heavy contention Postgres may abort some inserts with "deadlock detected" instead of the constraint error.
    // Either way the booking is refused; the invariant is that exactly one gets through.
    expect(ok).toBe(1);
    expect(rejected + other.filter((e) => /deadlock detected/.test(e)).length).toBeGreaterThan(0);
    expect(results.filter((r) => r.status === "rejected").length).toBe(N - 1);
    expect(other.every((e) => /deadlock detected/.test(e))).toBe(true);
    await (db as unknown as { end: () => Promise<void> }).end();
  });
});
