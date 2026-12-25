import type { Db } from "./db";
import { describeWindows, type Window } from "./match";
import { addMin, at, local } from "./time";
import { getClinic } from "./workflow";

/** Row shapes as the console receives them (timestamps arrive as ISO strings). */
type Appt = { id: string; dentistId: string; patient: string; patientId: string; proc: string; code: string; start: string; end: string; status: string; source: string; note: string; moved: boolean; urgent: boolean; leave: string | null; noteRead: boolean; desk: boolean };
type CaseRow = { id: string; patient: string; patientId: string; proc: string; code: string; minutes: number; price: number; status: string; words: string; rounds: number; createdAt: string; closedAt: string | null; latest: string; start: string | null; end: string | null; dentistId: string | null; dentist: string | null; consent: string; consentAt: string | null; gone: boolean; lastResort: { id: string; name: string; note: string; free: boolean; unread: boolean }[] | null; visitAt: string | null; wroteAfter: string | null };
type AskRow = { id: string; caseId: string; appointmentId: string; patient: string; patientId: string; proc: string; status: string; was: string; wasDentistId: string; wasEnd: string; start: string; end: string; dentistId: string; dentist: string; note: string; sentAt: string; expiresAt: string };
type OpeningRow = { id: string; dentistId: string; dentist: string; start: string; end: string; reason: string; status: string; wave: number; nextWaveAt: string | null; value: number; createdAt: string; closedAt: string | null; filledBy: string | null };
type OfferRow = { id: string; openingId: string; patient: string; patientId: string; status: string; wave: number; rank: number; score: number; reasons: string[]; start: string; expiresAt: string; sentAt: string; respondedAt: string | null };
type TraceRow = { id: number; actor: string; kind: string; summary: string; data: unknown; ms: number | null; at: string; openingId: string | null };

/** Everything the clinic console shows, in one read. */
export async function clinicState(db: Db, clinicId: string) {
  const c = await getClinic(db, clinicId);
  const now = new Date();
  const day = local(addMin(at(local(now, c.tz).date, "12:00", c.tz), 1440), c.tz).date; // tomorrow
  const dayStart = at(day, "00:00", c.tz), dayEnd = addMin(dayStart, 1440);

  const [dentists, appointments, openings, offers, waitlist, phones, msgs, trace, stats, cases, asks, slots] = await Promise.all([
    db.q<{ id: string; name: string }>("select id, name from dentists where clinic_id = $1 order by name desc", [clinicId]),
    db.q<Appt>(`select a.id, a.dentist_id as "dentistId", p.name as patient, p.id as "patientId", pr.name as proc, pr.code,
                 lower(a.during) as start, upper(a.during) as "end", a.status, a.source, a.note, a.moved_at is not null as moved, a.urgent,
                 case when (a.note_read->>'leave')::boolean then a.note_read->>'because'
                      when a.note <> '' and a.note_read is null and exists (select 1 from cases k where k.clinic_id = a.clinic_id and k.status in ('asking', 'approval', 'done') and k.procedure_code <> 'emergency') then 'the AI could not read the note' end as leave, a.note_read is not null as "noteRead", coalesce(a.note_read->>'by' = 'desk', false) as desk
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
    db.q<{ patient_id: string; direction: string; body: string; template: string | null; created_at: Date; delivered: boolean }>(
      `select patient_id, direction, body, template, created_at, delivered from messages m
       where clinic_id = $1 and patient_id in (select id from patients where clinic_id = $1 and playable) order by created_at, id`, [clinicId]),
    db.q<TraceRow>("select id, actor, kind, summary, data, ms, at, opening_id as \"openingId\" from trace where clinic_id = $1 order by id desc limit 120", [clinicId]),
    db.q<{ filled: number; recovered: number; total: number; median_sec: number | null; model: number; fallback: number; queued: number; failed: number; retries: number }>(
      `select
         (select count(*)::int from openings where clinic_id = $1 and status = 'filled') as filled,
         (select coalesce(sum(value_inr), 0)::int from openings where clinic_id = $1 and status = 'filled') as recovered,
         (select count(*)::int from openings where clinic_id = $1) as total,
         (select percentile_cont(0.5) within group (order by extract(epoch from closed_at - created_at))
            from openings where clinic_id = $1 and status = 'filled') as median_sec,
         (select count(*)::int from trace where clinic_id = $1 and data->>'source' = 'model') as model,
         (select count(*)::int from trace where clinic_id = $1 and data->>'source' = 'rules') as fallback,
         (select count(*)::int from jobs where clinic_id = $1 and status in ('queued', 'running')) as queued,
         (select count(*)::int from jobs where clinic_id = $1 and status = 'failed') as failed,
         (select count(*)::int from trace where clinic_id = $1 and kind = 'job_retry') as retries`, [clinicId]),
    db.q<CaseRow>(`select s.id, p.name as patient, p.id as "patientId", pr.name as proc, pr.code, pr.minutes, pr.price_inr as price, s.status, s.words, s.rounds, s.created_at as "createdAt", s.closed_at as "closedAt", s.latest, s.consent, s.consent_at as "consentAt",
                 s.plan->'urgent'->>'start' as start, s.plan->'urgent'->>'end' as "end", s.plan->'urgent'->>'dentistId' as "dentistId", d.name as dentist, s.last_resort as "lastResort",
                 case when s.status in ('failed', 'cancelled') then (select min(lower(b.during)) from appointments b where b.patient_id = s.patient_id and b.status = 'booked' and lower(b.during) > now() and lower(b.during) < s.latest) end as "visitAt",
                 case when s.status = 'failed' then (select m.body from messages m where m.patient_id = s.patient_id and m.direction = 'in' and m.created_at > s.closed_at order by m.created_at desc limit 1) end as "wroteAfter",
                 s.status = 'done' and not exists (select 1 from appointments b where b.clinic_id = s.clinic_id and b.patient_id = s.patient_id and b.status in ('booked', 'completed') and lower(b.during) = (s.plan->'urgent'->>'start')::timestamptz) as gone
          from cases s join patients p on p.id = s.patient_id join procedures pr on pr.code = s.procedure_code left join dentists d on d.id::text = s.plan->'urgent'->>'dentistId'
          where s.clinic_id = $1 order by s.created_at desc limit 10`, [clinicId]),
    db.q<AskRow>(`select k.id, k.case_id as "caseId", k.appointment_id as "appointmentId", p.name as patient, p.id as "patientId", pr.name as proc, k.status,
                 lower(k.was) as was, upper(k.was) as "wasEnd", lower(k.during) as start, upper(k.during) as "end", k.dentist_id as "dentistId", d.name as dentist,
                 k.was_dentist_id as "wasDentistId", a.note, k.sent_at as "sentAt", k.expires_at as "expiresAt"
          from asks k join cases s on s.id = k.case_id join patients p on p.id = k.patient_id join appointments a on a.id = k.appointment_id
          join procedures pr on pr.code = a.procedure_code join dentists d on d.id = k.dentist_id
          where s.clinic_id = $1 order by k.sent_at, k.id`, [clinicId]),
    db.q<{ dentistId: string; at: string; minutes: number }>('select dentist_id as "dentistId", at, minutes from emergency_slots where clinic_id = $1 order by at', [clinicId]),
  ]);
  // Danger signs nobody has called about yet, one per patient: each stays on the screen until the front desk says it has called.
  const alarms = await db.q<{ id: number; patient: string; sign: string }>(
    `select * from (select distinct on (t.data->>'patientId') t.id::int as id, t.data->>'patient' as patient, t.data->>'sign' as sign from trace t
      where t.clinic_id = $1 and t.kind = 'emergency' and t.data ? 'patientId'
        and not exists (select 1 from trace c where c.clinic_id = t.clinic_id and c.kind = 'called' and c.data->>'patientId' = t.data->>'patientId' and (c.data->>'upTo')::int >= t.id)
      order by t.data->>'patientId', t.id desc) x order by id`, [clinicId]);
  const kept = slots.map((x) => { const start = at(day, x.at, c.tz); return { dentistId: x.dentistId, start: start.toISOString(), end: addMin(start, x.minutes).toISOString() }; })
    .filter((x) => !appointments.some((a) => a.status === "booked" && a.dentistId === x.dentistId && new Date(a.start) < new Date(x.end) && new Date(x.start) < new Date(a.end)));

  return {
    clinic: { id: c.id, name: c.name, city: c.city, tz: c.tz, ttlSec: c.offer_ttl_sec, waveSize: c.wave_size, maxWaves: c.max_waves, chaos: c.chaos_llm_fail_rate },
    now, day, dentists, appointments, trace, kept, alarms,
    openings: openings.map((o) => ({ ...o, offers: offers.filter((f) => f.openingId === o.id) })),
    cases: cases.map((x) => ({ ...x, lastResort: x.visitAt ? null : x.lastResort, asks: asks.filter((k) => k.caseId === x.id) })),
    waitlist: waitlist.map((w) => ({
      id: w.id, patient: w.patient, proc: w.proc, when: describeWindows(w.windows), urgency: w.urgency, status: w.status, notes: w.notes,
      dentist: w.dentist, current: w.current, waitingDays: Math.floor((now.getTime() - new Date(w.created_at).getTime()) / 86_400_000),
    })),
    phones: phones.map((p) => ({
      ...p,
      messages: msgs.filter((m) => m.patient_id === p.id).map((m) => ({ dir: m.direction, body: m.body, template: m.template, at: m.created_at, delivered: m.delivered })),
      offer: offers.find((f) => f.patientId === p.id && f.status === "sent") ?? null,
      ask: asks.findLast((k) => k.patientId === p.id && (k.status === "sent" || k.status === "agreed")) ?? null,
      booking: appointments.find((a) => a.patientId === p.id && a.status === "booked") ?? null,
    })),
    stats: { ...stats[0], medianSec: stats[0].median_sec },
  };
}

export type ClinicState = Awaited<ReturnType<typeof clinicState>>;
