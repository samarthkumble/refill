import type { Db } from "./db";
import { describeWindows, type Window } from "./match";
import { addMin, at, local } from "./time";
import { getClinic } from "./workflow";

/** Row shapes as the console receives them (timestamps arrive as ISO strings). */
type Appt = { id: string; dentistId: string; patient: string; patientId: string; proc: string; code: string; start: string; end: string; status: string; source: string };
type OpeningRow = { id: string; dentistId: string; dentist: string; start: string; end: string; reason: string; status: string; wave: number; nextWaveAt: string | null; value: number; createdAt: string; closedAt: string | null; filledBy: string | null };
type OfferRow = { id: string; openingId: string; patient: string; patientId: string; status: string; wave: number; rank: number; score: number; reasons: string[]; start: string; expiresAt: string; sentAt: string; respondedAt: string | null };
type TraceRow = { id: number; actor: string; kind: string; summary: string; data: unknown; ms: number | null; at: string; openingId: string | null };

/** Everything the clinic console shows, in one read. */
export async function clinicState(db: Db, clinicId: string) {
  const c = await getClinic(db, clinicId);
  const now = new Date();
  const day = local(addMin(at(local(now, c.tz).date, "12:00", c.tz), 1440), c.tz).date; // tomorrow
  const dayStart = at(day, "00:00", c.tz), dayEnd = addMin(dayStart, 1440);

  const [dentists, appointments, openings, offers, waitlist, phones, msgs, trace, stats] = await Promise.all([
    db.q<{ id: string; name: string }>("select id, name from dentists where clinic_id = $1 order by name desc", [clinicId]),
    db.q<Appt>(`select a.id, a.dentist_id as "dentistId", p.name as patient, p.id as "patientId", pr.name as proc, pr.code,
                 lower(a.during) as start, upper(a.during) as "end", a.status, a.source
          from appointments a join patients p on p.id = a.patient_id join procedures pr on pr.code = a.procedure_code
          where a.clinic_id = $1 and a.during && tstzrange($2::timestamptz, $3::timestamptz) order by lower(a.during)`,
      [clinicId, dayStart.toISOString(), dayEnd.toISOString()]),
    db.q<OpeningRow>(`select o.id, o.dentist_id as "dentistId", d.name as dentist, lower(o.during) as start, upper(o.during) as "end", o.reason,
                 o.status, o.wave, o.next_wave_at as "nextWaveAt", o.value_inr as value, o.created_at as "createdAt", o.closed_at as "closedAt",
                 (select p.name from appointments a join patients p on p.id = a.patient_id where a.id = o.filled_appointment_id) as "filledBy"
          from openings o join dentists d on d.id = o.dentist_id where o.clinic_id = $1 order by o.created_at desc limit 30`, [clinicId]),
    db.q<OfferRow>(`select f.id, f.opening_id as "openingId", p.name as patient, p.id as "patientId", f.status, f.wave, f.rank, f.score, f.reasons,
                 lower(f.during) as start, f.expires_at as "expiresAt", f.sent_at as "sentAt", f.responded_at as "respondedAt"
          from offers f join patients p on p.id = f.patient_id join openings o on o.id = f.opening_id
          where o.clinic_id = $1 order by f.wave, f.rank`, [clinicId]),
    db.q<{ id: string; patient: string; proc: string; windows: Window[]; urgency: number; status: string; notes: string; created_at: Date; dentist: string | null; current: Date | null }>(
      `select w.id, p.name as patient, pr.name as proc, w.windows, w.urgency, w.status, w.notes, w.created_at, d.name as dentist,
              lower(ca.during) as current
       from waitlist w join patients p on p.id = w.patient_id join procedures pr on pr.code = w.procedure_code
       left join dentists d on d.id = w.dentist_id left join appointments ca on ca.id = w.current_appointment_id
       where w.clinic_id = $1 order by w.status, w.created_at`, [clinicId]),
    db.q<{ id: string; name: string; lang: string }>("select id, name, lang from patients where clinic_id = $1 and playable order by phone", [clinicId]),
    db.q<{ patient_id: string; direction: string; body: string; created_at: Date; delivered: boolean }>(
      `select patient_id, direction, body, created_at, delivered from messages m
       where clinic_id = $1 and patient_id in (select id from patients where clinic_id = $1 and playable) order by created_at, id`, [clinicId]),
    db.q<TraceRow>("select id, actor, kind, summary, data, ms, at, opening_id as \"openingId\" from trace where clinic_id = $1 order by id desc limit 120", [clinicId]),
    db.q<{ filled: number; recovered: number; total: number; median_sec: number | null; model: number; fallback: number; queued: number; failed: number; retries: number }>(
      `select
         (select count(*)::int from openings where clinic_id = $1 and status = 'filled') as filled,
         (select coalesce(sum(value_inr), 0)::int from openings where clinic_id = $1 and status = 'filled') as recovered,
         (select count(*)::int from openings where clinic_id = $1) as total,
         (select percentile_cont(0.5) within group (order by extract(epoch from closed_at - created_at))
            from openings where clinic_id = $1 and status = 'filled') as median_sec,
         (select count(*)::int from trace where clinic_id = $1 and kind = 'intent' and data->>'source' = 'model') as model,
         (select count(*)::int from trace where clinic_id = $1 and kind = 'intent' and data->>'source' = 'rules') as fallback,
         (select count(*)::int from jobs where clinic_id = $1 and status in ('queued', 'running')) as queued,
         (select count(*)::int from jobs where clinic_id = $1 and status = 'failed') as failed,
         (select count(*)::int from trace where clinic_id = $1 and kind = 'job_retry') as retries`, [clinicId]),
  ]);

  return {
    clinic: { id: c.id, name: c.name, city: c.city, tz: c.tz, ttlSec: c.offer_ttl_sec, waveSize: c.wave_size, maxWaves: c.max_waves, chaos: c.chaos_llm_fail_rate },
    now, day, dentists, appointments, trace,
    openings: openings.map((o) => ({ ...o, offers: offers.filter((f) => f.openingId === o.id) })),
    waitlist: waitlist.map((w) => ({
      id: w.id, patient: w.patient, proc: w.proc, when: describeWindows(w.windows), urgency: w.urgency, status: w.status, notes: w.notes,
      dentist: w.dentist, current: w.current, waitingDays: Math.floor((now.getTime() - new Date(w.created_at).getTime()) / 86_400_000),
    })),
    phones: phones.map((p) => ({
      ...p,
      messages: msgs.filter((m) => m.patient_id === p.id).map((m) => ({ dir: m.direction, body: m.body, at: m.created_at, delivered: m.delivered })),
      offer: offers.find((f) => f.patientId === p.id && f.status === "sent") ?? null,
      booking: appointments.find((a) => a.patientId === p.id && a.status === "booked") ?? null,
    })),
    stats: { ...stats[0], medianSec: stats[0].median_sec },
  };
}

export type ClinicState = Awaited<ReturnType<typeof clinicState>>;
