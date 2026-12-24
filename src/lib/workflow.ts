import { randomUUID } from "node:crypto";
import type { Db } from "./db";
import { must } from "./db";
import { rank, type Candidate, type Window } from "./match";
import { render, type TemplateName } from "./messages";
import { claim, enqueue, fail, finish, type Job } from "./queue";
import { addMin, at, fmtDay, fmtTime, local, toMin, type Lang } from "./time";
import { detectLang, LANG_NAME } from "./lang";
import { dangerIn } from "./reader";
import { triage, type Intent } from "./triage";
import { askFor, handleAskReply, emergency, handleUrgentReply, helpInPain, think, timeoutApproval, timeoutAsk, timeoutConsent, wakeCases } from "./room";

// ---------------------------------------------------------------- rows

export type Clinic = {
  id: string; name: string; city: string; tz: string; offer_ttl_sec: number; wave_size: number; max_waves: number;
  quiet_from: string | null; quiet_to: string | null; chaos_llm_fail_rate: number; demo: boolean;
};
export type Patient = { id: string; clinic_id: string; name: string; phone: string; lang: Lang; travel_min: number; visits: number; no_shows: number };
type Opening = { id: string; clinic_id: string; dentist_id: string; start: Date; end: Date; reason: string; status: string; wave: number; source_appointment_id: string | null };
type Offer = {
  id: string; opening_id: string; waitlist_id: string; patient_id: string; procedure_code: string; start: Date; end: Date;
  wave: number; status: string; expires_at: Date;
};

const OPEN_HOUR = "09:00", CLOSE_HOUR = "20:00";
const CONFIDENT = 0.6; // below this, a state-changing intent goes to the front desk instead

export const getClinic = async (db: Db, id: string) => must((await db.q<Clinic>("select * from clinics where id = $1", [id]))[0], "clinic");
export const getPatient = async (db: Db, id: string) => must((await db.q<Patient>("select * from patients where id = $1", [id]))[0], "patient");

async function getOpening(db: Db, id: string, lock = false) {
  const rows = await db.q<Opening>(
    `select id, clinic_id, dentist_id, lower(during) as start, upper(during) as "end", reason, status, wave, source_appointment_id
     from openings where id = $1 ${lock ? "for update" : ""}`, [id]);
  return must(rows[0], "opening");
}

async function getOffer(db: Db, id: string) {
  const rows = await db.q<Offer>(
    `select id, opening_id, waitlist_id, patient_id, procedure_code, lower(during) as start, upper(during) as "end", wave, status, expires_at
     from offers where id = $1`, [id]);
  return must(rows[0], "offer");
}

export const proc = async (db: Db, code: string) =>
  must((await db.q<{ code: string; name: string; minutes: number; price_inr: number }>("select * from procedures where code = $1", [code]))[0], "procedure");
export const dentistName = async (db: Db, id: string) => must((await db.q<{ name: string }>("select name from dentists where id = $1", [id]))[0], "dentist").name;

// ---------------------------------------------------------------- trace and messages

export async function trace(db: Db, t: { clinicId: string; openingId?: string | null; actor: string; kind: string; summary: string; data?: unknown; ms?: number }) {
  await db.q("insert into trace (clinic_id, opening_id, actor, kind, summary, data, ms) values ($1, $2, $3, $4, $5, $6, $7)",
    [t.clinicId, t.openingId ?? null, t.actor, t.kind, t.summary, JSON.stringify(t.data ?? {}), t.ms ?? null]);
}

/** Queues a template message; the deliver job sends it through the channel, with retries. */
export async function send(db: Db, c: Clinic, p: Patient, template: TemplateName, vars: Record<string, string | number> = {}) {
  const body = render(template, p.lang, { name: p.name.split(" ")[0], clinic: c.name, ...vars });
  const [m] = await db.q<{ id: string }>(
    "insert into messages (clinic_id, patient_id, direction, body, template, provider_id) values ($1, $2, 'out', $3, $4, $5) returning id",
    [c.id, p.id, body, template, randomUUID()]);
  await enqueue(db, { clinicId: c.id, kind: "deliver", payload: { messageId: m.id } });
  return body;
}

/** Inbound message from the channel. The channel's message id makes webhook retries harmless. */
export async function receive(db: Db, clinicId: string, patientId: string, body: string, providerId: string) {
  const rows = await db.q<{ id: string }>(
    `insert into messages (clinic_id, patient_id, direction, body, provider_id, delivered) values ($1, $2, 'in', $3, $4, true)
     on conflict (clinic_id, direction, provider_id) do nothing returning id`, [clinicId, patientId, body.slice(0, 1000), providerId]);
  if (!rows[0]) return { duplicate: true as const };
  await enqueue(db, { clinicId, kind: "inbound", payload: { messageId: rows[0].id }, dedupeKey: `inbound:${rows[0].id}` });
  return { duplicate: false as const, messageId: rows[0].id };
}

export const when = (c: Clinic, d: Date, lang: Lang = "en") => ({ day: fmtDay(d, c.tz, lang), time: fmtTime(d, c.tz, lang) });

// ---------------------------------------------------------------- openings

/** Frees a booked slot and starts refilling it. */
export async function openSlot(db: Db, c: Clinic, apt: { id: string; dentist_id: string; start: Date; end: Date; procedure_code: string },
  reason: "cancelled" | "no_show" | "moved_up" | "manual", startOverride?: Date): Promise<string | null> {
  if (apt.procedure_code === "emergency") { // a slot kept for pain is never offered to the ordinary waitlist
    await trace(db, { clinicId: c.id, actor: "supervisor", kind: "opening", summary: `An emergency slot is free again: ${fmtDay(apt.start, c.tz)} ${fmtTime(apt.start, c.tz)}` });
    await wakeCases(db, c.id, "an emergency slot is free again");
    return null;
  }
  const start = startOverride ?? apt.start;
  const p = await proc(db, apt.procedure_code);
  const [o] = await db.q<{ id: string }>(
    `insert into openings (clinic_id, dentist_id, during, reason, source_appointment_id, value_inr)
     values ($1, $2, tstzrange($3::timestamptz, $4::timestamptz, '[)'), $5, $6, $7) returning id`,
    [c.id, apt.dentist_id, start.toISOString(), apt.end.toISOString(), reason, apt.id, p.price_inr]);
  const dn = await dentistName(db, apt.dentist_id);
  await trace(db, { clinicId: c.id, openingId: o.id, actor: "supervisor", kind: "opening",
    summary: `Slot freed (${reason.replace("_", " ")}): ${dn}, ${fmtDay(start, c.tz)} ${fmtTime(start, c.tz)}-${fmtTime(apt.end, c.tz)}`,
    data: { reason, dentist: dn } });
  // someone in pain is waiting for a time: let their case look at this slot before it goes to the waitlist
  const waiting = await wakeCases(db, c.id, `a slot was freed: ${dn}, ${fmtDay(start, c.tz)} ${fmtTime(start, c.tz)}`);
  await enqueue(db, { clinicId: c.id, kind: "wave", payload: { openingId: o.id, wave: 1 }, dedupeKey: `wave:${o.id}:1`, runAt: waiting ? new Date(Date.now() + 45_000) : undefined });
  return o.id;
}

export async function cancelAppointment(db: Db, clinicId: string, appointmentId: string, reason: "cancelled" | "manual" = "cancelled") {
  return db.tx(async (t) => {
    const c = await getClinic(t, clinicId);
    const [apt] = await t.q<{ id: string; dentist_id: string; start: Date; end: Date; procedure_code: string; status: string }>(
      `select id, dentist_id, lower(during) as start, upper(during) as "end", procedure_code, status from appointments
       where id = $1 and clinic_id = $2 for update`, [appointmentId, clinicId]);
    if (!apt || apt.status !== "booked") return null;
    await t.q("update appointments set status = 'cancelled' where id = $1", [apt.id]);
    await t.q("update asks set status = 'withdrawn' where appointment_id = $1 and status in ('sent', 'agreed')", [apt.id]);
    if (apt.start.getTime() <= Date.now()) return null; // nothing left to refill
    return openSlot(t, c, apt, reason);
  });
}

/** Patient didn't arrive: record it and refill what is left of the slot. */
export async function markNoShow(db: Db, clinicId: string, appointmentId: string) {
  return db.tx(async (t) => {
    const c = await getClinic(t, clinicId);
    const [apt] = await t.q<{ id: string; dentist_id: string; patient_id: string; start: Date; end: Date; procedure_code: string; status: string }>(
      `select id, dentist_id, patient_id, lower(during) as start, upper(during) as "end", procedure_code, status from appointments
       where id = $1 and clinic_id = $2 for update`, [appointmentId, clinicId]);
    if (!apt || apt.status !== "booked") return null;
    await t.q("update appointments set status = 'no_show' where id = $1", [apt.id]);
    await t.q("update patients set no_shows = no_shows + 1 where id = $1", [apt.patient_id]);
    const from = new Date(Math.max(apt.start.getTime(), Date.now()));
    if (apt.end.getTime() - from.getTime() < 15 * 60_000) return null;
    return openSlot(t, c, apt, "no_show", from);
  });
}

// ---------------------------------------------------------------- waves

export function inQuietHours(c: Clinic, now: Date) {
  if (!c.quiet_from || !c.quiet_to) return null;
  const m = toMin(local(now, c.tz).hhmm), f = toMin(c.quiet_from.slice(0, 5)), to = toMin(c.quiet_to.slice(0, 5));
  const quiet = f > to ? m >= f || m < to : m >= f && m < to;
  if (!quiet) return null;
  const today = local(now, c.tz).date;
  let resume = at(today, c.quiet_to.slice(0, 5), c.tz);
  if (resume <= now) resume = addMin(resume, 24 * 60);
  return resume;
}

async function loadCandidates(db: Db, o: Opening): Promise<Candidate[]> {
  const rows = await db.q<{
    waitlist_id: string; patient_id: string; name: string; code: string; pname: string; minutes: number; price_inr: number;
    dentist_id: string | null; windows: Window[]; urgency: 1 | 2 | 3; created_at: Date; current_start: Date | null;
    travel_min: number; visits: number; no_shows: number; offered: boolean; pending: boolean;
  }>(
    `select w.id as waitlist_id, p.id as patient_id, p.name, pr.code, pr.name as pname, pr.minutes, pr.price_inr,
            w.dentist_id, w.windows, w.urgency, w.created_at, lower(ca.during) as current_start,
            p.travel_min, p.visits, p.no_shows,
            exists (select 1 from offers f where f.opening_id = $2 and f.patient_id = p.id) as offered,
            exists (select 1 from offers f where f.patient_id = p.id and f.status = 'sent' and f.expires_at > now()) as pending
     from waitlist w join patients p on p.id = w.patient_id join procedures pr on pr.code = w.procedure_code
     left join appointments ca on ca.id = w.current_appointment_id and ca.status = 'booked'
     where w.clinic_id = $1 and w.status = 'active'`, [o.clinic_id, o.id]);
  const busy = await db.q<{ patient_id: string; start: Date; end: Date }>(
    `select patient_id, lower(during) as start, upper(during) as "end" from appointments
     where clinic_id = $1 and status = 'booked' and during && tstzrange($2::timestamptz, $3::timestamptz)`,
    [o.clinic_id, o.start.toISOString(), o.end.toISOString()]);
  return rows.map((r) => ({
    waitlistId: r.waitlist_id, patientId: r.patient_id, name: r.name,
    procedure: { code: r.code, name: r.pname, minutes: r.minutes, priceInr: r.price_inr },
    dentistId: r.dentist_id, windows: r.windows, urgency: r.urgency, createdAt: r.created_at,
    currentStart: r.current_start, travelMin: r.travel_min, visits: r.visits, noShows: r.no_shows, alreadyOffered: r.offered, pendingOffer: r.pending,
    busy: busy.filter((b) => b.patient_id === r.patient_id).map((b) => ({ start: b.start, end: b.end })),
  }));
}

async function runWave(db: Db, openingId: string, wave: number) {
  await db.tx(async (t) => {
    const o = await getOpening(t, openingId, true);
    if (!["open", "offering"].includes(o.status) || o.wave >= wave) return;
    const c = await getClinic(t, o.clinic_id);
    const now = new Date();
    const resume = inQuietHours(c, now);
    if (resume) {
      await trace(t, { clinicId: c.id, openingId: o.id, actor: "outreach", kind: "quiet_hours", summary: `Quiet hours: wave ${wave} waits until ${fmtTime(resume, c.tz)}` });
      await enqueue(t, { clinicId: c.id, kind: "wave", payload: { openingId: o.id, wave }, runAt: resume, dedupeKey: `wave:${o.id}:${wave}:quiet` });
      return;
    }
    const t0 = Date.now();
    const { ranked, rejected } = rank({ dentistId: o.dentist_id, start: o.start, end: o.end }, await loadCandidates(t, o), now, c.tz);
    const pick = ranked.slice(0, c.wave_size);
    await trace(t, { clinicId: c.id, openingId: o.id, actor: "matcher", kind: "ranked", ms: Date.now() - t0,
      summary: pick.length ? `Ranked ${ranked.length} who fit; ${rejected.filter((r) => !r.c.alreadyOffered).length} ruled out` : "No one on the waitlist fits this slot",
      data: {
        ranked: ranked.map((r) => ({ name: r.c.name, proc: r.c.procedure.name, score: r.score, reasons: r.reasons })),
        rejected: rejected.filter((r) => !r.c.alreadyOffered).map((r) => ({ name: r.c.name, why: r.why })),
      } });

    if (pick.length === 0) {
      const [{ n }] = await t.q<{ n: number }>("select count(*)::int as n from offers where opening_id = $1 and status = 'sent'", [o.id]);
      if (n === 0) {
        await t.q("update openings set status = 'unfilled', closed_at = now(), next_wave_at = null where id = $1", [o.id]);
        await trace(t, { clinicId: c.id, openingId: o.id, actor: "supervisor", kind: "unfilled", summary: "Nobody left to offer; front desk notified" });
      } else {
        await t.q("update openings set next_wave_at = null where id = $1", [o.id]);
      }
      return;
    }

    const nextAt = new Date(now.getTime() + c.offer_ttl_sec * 1000);
    const dn = await dentistName(t, o.dentist_id);
    for (const [i, r] of pick.entries()) {
      // An offer stays claimable until the latest moment this patient could still reach the clinic.
      const validUntil = new Date(o.start.getTime() - r.c.travelMin * 60_000);
      await t.q(
        `insert into offers (opening_id, waitlist_id, patient_id, procedure_code, during, wave, rank, score, reasons, expires_at)
         values ($1, $2, $3, $4, tstzrange($5::timestamptz, $6::timestamptz, '[)'), $7, $8, $9, $10, $11)`,
        [o.id, r.c.waitlistId, r.c.patientId, r.c.procedure.code, r.start.toISOString(), r.end.toISOString(), wave, i + 1, r.score,
          JSON.stringify(r.reasons), validUntil.toISOString()]);
      const p = await getPatient(t, r.c.patientId);
      await send(t, c, p, r.c.currentStart ? "offer" : "offer_new", { proc: r.c.procedure.name, dentist: dn, ...when(c, r.start, p.lang) });
    }
    const last = wave >= c.max_waves;
    await t.q("update openings set status = 'offering', wave = $2, next_wave_at = $3 where id = $1", [o.id, wave, last ? null : nextAt.toISOString()]);
    const gap = c.offer_ttl_sec < 120 ? `${c.offer_ttl_sec} s` : `${Math.round(c.offer_ttl_sec / 60)} min`;
    await trace(t, { clinicId: c.id, openingId: o.id, actor: "outreach", kind: "wave",
      summary: `Wave ${wave}: offered to ${pick.map((r) => r.c.name.split(" ")[0]).join(", ")}${last ? " (last wave)" : ` (next wave in ${gap} if no yes)`}` });
    if (!last) await enqueue(t, { clinicId: c.id, kind: "next_wave", payload: { openingId: o.id, wave }, runAt: nextAt, dedupeKey: `next:${o.id}:${wave}` });
    await scheduleClose(t, c.id, o);
  });
}

/** Earlier offers stay open; each wave only widens who can say yes. The first yes from any wave wins. */
async function nextWave(db: Db, openingId: string, wave: number) {
  await db.tx(async (t) => {
    const o = await getOpening(t, openingId, true);
    if (o.status !== "offering" || o.wave !== wave) return;
    const c = await getClinic(t, o.clinic_id);
    if (wave >= c.max_waves) return;
    const [{ open, declined }] = await t.q<{ open: number; declined: number }>(
      `select count(*) filter (where status = 'sent')::int as open, count(*) filter (where status = 'declined')::int as declined
       from offers where opening_id = $1`, [o.id]);
    await trace(t, { clinicId: c.id, openingId: o.id, actor: "supervisor", kind: "next_wave",
      summary: `No yes yet (${open} still open, ${declined} declined); widening to wave ${wave + 1}` });
    await enqueue(t, { clinicId: c.id, kind: "wave", payload: { openingId: o.id, wave: wave + 1 }, dedupeKey: `wave:${o.id}:${wave + 1}` });
  });
}

/** The slot closes when no offered patient can reach the clinic in time any more. */
async function scheduleClose(t: Db, clinicId: string, o: Opening) {
  const [r] = await t.q<{ at: Date | null }>("select max(expires_at) as at from offers where opening_id = $1", [o.id]);
  const at = r?.at && r.at < o.start ? r.at : new Date(o.start.getTime() - 10 * 60_000);
  await enqueue(t, { clinicId, kind: "close", payload: { openingId: o.id }, runAt: at, dedupeKey: `close:${o.id}:${at.getTime()}` });
}

async function closeOpening(db: Db, openingId: string, why: string) {
  await db.tx(async (t) => {
    const o = await getOpening(t, openingId, true);
    if (o.status !== "offering" && o.status !== "open") return;
    const [still] = await t.q<{ n: number }>("select count(*)::int as n from offers where opening_id = $1 and status = 'sent' and expires_at > now()", [o.id]);
    if (still.n > 0 && why === "timer") { await scheduleClose(t, o.clinic_id, o); return; } // a later wave extended the window
    const c = await getClinic(t, o.clinic_id);
    const expired = await t.q<{ patient_id: string; start: Date }>(
      "update offers set status = 'expired', responded_at = now() where opening_id = $1 and status = 'sent' returning patient_id, lower(during) as start", [o.id]);
    for (const e of expired) await send(t, c, await getPatient(t, e.patient_id), "expired", { time: fmtTime(e.start, c.tz) });
    await t.q("update openings set status = 'unfilled', closed_at = now(), next_wave_at = null where id = $1", [o.id]);
    await trace(t, { clinicId: c.id, openingId: o.id, actor: "supervisor", kind: "unfilled",
      summary: `Closed without a yes after ${o.wave} wave${o.wave === 1 ? "" : "s"} (${why === "timer" ? "too close to the slot" : why}); front desk notified` });
  });
}

// ---------------------------------------------------------------- offer replies

/** First yes wins. The row lock on the opening serialises concurrent yeses; exclusion constraints back it up. */
export async function claimOffer(db: Db, offerId: string) {
  return db.tx(async (t) => {
    const pre = await getOffer(t, offerId);
    const o = await getOpening(t, pre.opening_id, true);
    const f = await getOffer(t, offerId); // re-read under the lock
    const c = await getClinic(t, o.clinic_id);
    const p = await getPatient(t, f.patient_id);
    const pr = await proc(t, f.procedure_code);
    const dn = await dentistName(t, o.dentist_id);
    const w = when(c, f.start, p.lang);

    if (f.status === "accepted") return { result: "already" as const };
    if (f.status !== "sent") {
      await send(t, c, p, f.status === "expired" ? "expired" : "taken", { time: w.time });
      return { result: f.status === "expired" ? ("expired" as const) : ("lost" as const) };
    }
    if (f.expires_at.getTime() <= Date.now()) {
      await t.q("update offers set status = 'expired', responded_at = now() where id = $1", [f.id]);
      await send(t, c, p, "expired", { time: w.time });
      return { result: "expired" as const };
    }
    if (o.status !== "offering") {
      await t.q("update offers set status = 'lost', responded_at = now() where id = $1", [f.id]);
      await send(t, c, p, "taken", { time: w.time });
      await trace(t, { clinicId: c.id, openingId: o.id, actor: "supervisor", kind: "lost", summary: `${p.name.split(" ")[0]} said yes too late; told it's taken` });
      return { result: "lost" as const };
    }
    const clash = await t.q("select 1 from appointments where status = 'booked' and (patient_id = $1 or dentist_id = $2) and during && tstzrange($3::timestamptz, $4::timestamptz)",
      [p.id, o.dentist_id, f.start.toISOString(), f.end.toISOString()]);
    if (clash.length) {
      await t.q("update offers set status = 'withdrawn', responded_at = now() where id = $1", [f.id]);
      await send(t, c, p, "handoff");
      await trace(t, { clinicId: c.id, openingId: o.id, actor: "supervisor", kind: "conflict", summary: `${p.name.split(" ")[0]}'s yes clashes with another booking; front desk notified` });
      return { result: "conflict" as const };
    }

    const [apt] = await t.q<{ id: string }>(
      `insert into appointments (clinic_id, dentist_id, patient_id, procedure_code, during, source, opening_id)
       values ($1, $2, $3, $4, tstzrange($5::timestamptz, $6::timestamptz, '[)'), 'refill', $7) returning id`,
      [c.id, o.dentist_id, p.id, f.procedure_code, f.start.toISOString(), f.end.toISOString(), o.id]);
    await t.q("update offers set status = 'accepted', responded_at = now() where id = $1", [f.id]);
    await t.q("update openings set status = 'filled', filled_appointment_id = $2, value_inr = $3, closed_at = now(), next_wave_at = null where id = $1", [o.id, apt.id, pr.price_inr]);
    const [wl] = await t.q<{ current_appointment_id: string | null }>("update waitlist set status = 'booked' where id = $1 returning current_appointment_id", [f.waitlist_id]);

    const losers = await t.q<{ patient_id: string }>(
      "update offers set status = 'withdrawn', responded_at = now() where opening_id = $1 and status = 'sent' returning patient_id", [o.id]);
    for (const l of losers) await send(t, c, await getPatient(t, l.patient_id), "taken", { time: fmtTime(f.start, c.tz) });

    let moved: { start: Date } | null = null;
    if (wl?.current_appointment_id) {
      const [old] = await t.q<{ id: string; dentist_id: string; start: Date; end: Date; procedure_code: string }>(
        `update appointments set status = 'cancelled' where id = $1 and status = 'booked' and lower(during) > $2::timestamptz
         returning id, dentist_id, lower(during) as start, upper(during) as "end", procedure_code`, [wl.current_appointment_id, f.start.toISOString()]);
      if (old) {
        moved = old;
        await openSlot(t, c, old, "moved_up");
      }
    }
    if (moved) {
      const ow = when(c, moved.start, p.lang);
      await send(t, c, p, "booked_moved", { proc: pr.name, dentist: dn, ...w, oldDay: ow.day, oldTime: ow.time });
    } else {
      await send(t, c, p, "booked", { proc: pr.name, dentist: dn, ...w });
    }
    await trace(t, { clinicId: c.id, openingId: o.id, actor: "supervisor", kind: "filled",
      summary: `${p.name.split(" ")[0]} got the slot (first yes)${losers.length ? `; ${losers.length} other${losers.length > 1 ? "s" : ""} told it's taken` : ""}. ₹${pr.price_inr.toLocaleString("en-IN")} recovered`,
      data: { appointmentId: apt.id, movedUp: !!moved } });
    return { result: "booked" as const, appointmentId: apt.id };
  });
}

async function declineOffer(db: Db, offerId: string) {
  await db.tx(async (t) => {
    const f = await getOffer(t, offerId);
    const o = await getOpening(t, f.opening_id, true);
    const c = await getClinic(t, o.clinic_id);
    const p = await getPatient(t, f.patient_id);
    if (f.status !== "sent") return;
    await t.q("update offers set status = 'declined', responded_at = now() where id = $1", [f.id]);
    const [{ has_current }] = await t.q<{ has_current: boolean }>("select current_appointment_id is not null as has_current from waitlist where id = $1", [f.waitlist_id]);
    await send(t, c, p, has_current ? "declined_keep" : "declined_wait");
    const [{ n }] = await t.q<{ n: number }>("select count(*)::int as n from offers where opening_id = $1 and status = 'sent'", [o.id]);
    if (n === 0 && o.status === "offering") {
      if (o.wave >= c.max_waves) await enqueue(t, { clinicId: c.id, kind: "close", payload: { openingId: o.id, why: "everyone declined" }, dedupeKey: `close:${o.id}:declined` });
      else await enqueue(t, { clinicId: c.id, kind: "next_wave", payload: { openingId: o.id, wave: o.wave }, dedupeKey: `next:${o.id}:${o.wave}:early` });
    }
  });
}

/** "Can I come at 5:30 instead?" Moves the offer if the chair is actually free for the whole treatment. */
async function negotiate(db: Db, offerId: string, hhmm: string) {
  await db.tx(async (t) => {
    const f = await getOffer(t, offerId);
    const o = await getOpening(t, f.opening_id, true);
    const c = await getClinic(t, o.clinic_id);
    const p = await getPatient(t, f.patient_id);
    const pr = await proc(t, f.procedure_code);
    if (f.status !== "sent" || o.status !== "offering") return;
    const date = local(f.start, c.tz).date;
    const start = at(date, hhmm, c.tz);
    const end = addMin(start, pr.minutes);
    const asked = fmtTime(start, c.tz);
    const why: string[] = [];
    if (toMin(hhmm) < toMin(OPEN_HOUR) || toMin(local(end, c.tz).hhmm) > toMin(CLOSE_HOUR) || local(end, c.tz).date !== date) why.push("outside clinic hours");
    if (start.getTime() < Date.now() + p.travel_min * 60_000) why.push("too soon to reach the clinic");
    // It must still refill the freed slot: at least half the treatment inside it, not just any free chair time.
    const overlapMin = (Math.min(end.getTime(), o.end.getTime()) - Math.max(start.getTime(), o.start.getTime())) / 60_000;
    if (overlapMin < pr.minutes / 2) why.push(`too far from the freed slot (${fmtTime(o.start, c.tz)}-${fmtTime(o.end, c.tz)})`);
    const busy = await t.q<{ id: string }>(
      `select id from appointments where status = 'booked' and dentist_id = $1 and during && tstzrange($2::timestamptz, $3::timestamptz)`,
      [o.dentist_id, start.toISOString(), end.toISOString()]);
    if (busy.length) why.push("the dentist has another patient then");
    const saved = await t.q<{ at: string; minutes: number }>("select at, minutes from emergency_slots where dentist_id = $1", [o.dentist_id]);
    if (saved.some((x) => at(date, x.at, c.tz) < end && start < addMin(at(date, x.at, c.tz), x.minutes))) why.push("that time is kept for emergencies");
    const other = await t.q("select 1 from openings where dentist_id = $1 and id <> $2 and status = 'offering' and during && tstzrange($3::timestamptz, $4::timestamptz)",
      [o.dentist_id, o.id, start.toISOString(), end.toISOString()]);
    if (other.length) why.push("that time is being offered to someone else");

    if (why.length) {
      await send(t, c, p, "counter_no", { asked, time: fmtTime(f.start, c.tz) });
      await trace(t, { clinicId: c.id, openingId: o.id, actor: "negotiator", kind: "counter_no", summary: `${p.name.split(" ")[0]} asked for ${asked}: refused (${why.join("; ")})` });
      return;
    }
    await t.q("update offers set during = tstzrange($2::timestamptz, $3::timestamptz, '[)') where id = $1", [f.id, start.toISOString(), end.toISOString()]);
    await send(t, c, p, "counter_ok", { proc: pr.name, ...when(c, start, p.lang) });
    await trace(t, { clinicId: c.id, openingId: o.id, actor: "negotiator", kind: "counter_ok",
      summary: `${p.name.split(" ")[0]} asked for ${asked}: chair free ${asked}-${fmtTime(end, c.tz)}, offer moved` });
  });
}

// ---------------------------------------------------------------- inbound

async function handleInbound(db: Db, messageId: string) {
  const [m] = await db.q<{ id: string; clinic_id: string; patient_id: string; body: string; created_at: Date }>(
    "select id, clinic_id, patient_id, body, created_at from messages where id = $1", [messageId]);
  if (!m) return;
  const c = await getClinic(db, m.clinic_id);
  const p = await getPatient(db, m.patient_id);
  // Whatever they write now, the front desk should read it before anyone picks a stopped search up again.
  await db.q("update cases set last_resort = null where patient_id = $1 and status = 'failed' and last_resort is not null", [p.id]);
  // The offer this message can be answering: the latest one sent BEFORE the message arrived, whatever its state now.
  // A "yes" typed before a newer offer reached the phone must not accept that newer offer.
  const [offer] = await db.q<{ id: string; start: Date; pname: string; dentist: string; status: string }>(
    `select f.id, lower(f.during) as start, pr.name as pname, d.name as dentist, f.status from offers f
     join openings o on o.id = f.opening_id join procedures pr on pr.code = f.procedure_code join dentists d on d.id = o.dentist_id
     where f.patient_id = $1 and f.sent_at <= $2::timestamptz and f.sent_at > $2::timestamptz - interval '1 day'
     order by f.sent_at desc limit 1`, [p.id, m.created_at.toISOString()]);
  const [booking] = await db.q<{ id: string; start: Date; pname: string; dentist: string }>(
    `select a.id, lower(a.during) as start, pr.name as pname, d.name as dentist from appointments a
     join procedures pr on pr.code = a.procedure_code join dentists d on d.id = a.dentist_id
     where a.patient_id = $1 and a.status = 'booked' and lower(a.during) > now() order by lower(a.during) limit 1`, [p.id]);
  const describe = (x?: { start: Date; pname: string; dentist: string }) => x ? `${x.pname} on ${fmtDay(x.start, c.tz)} at ${fmtTime(x.start, c.tz)} with ${x.dentist}` : null;

  // Reply in the language the patient writes in, when we have templates for it (detected by code, not the model).
  const wrote = detectLang(m.body);
  if (wrote && wrote !== p.lang) {
    await db.q("update patients set lang = $2 where id = $1", [p.id, wrote]);
    await trace(db, { clinicId: c.id, actor: "triage", kind: "language", summary: `${p.name.split(" ")[0]} writes in ${LANG_NAME[wrote]}: replies switch to ${LANG_NAME[wrote]}` });
    p.lang = wrote;
  }
  // Did we ask them to move their visit? Then this is the answer to that, unless a newer slot offer came after it.
  const ask = await askFor(db, p.id, m.created_at);
  if (ask && (!offer || offer.status !== "sent") && await handleAskReply(db, c, p, ask, m.body)) return;

  // The patient in pain is asked too: does the time we found suit them?
  if ((!offer || offer.status !== "sent") && await handleUrgentReply(db, c, p, m.body, m.created_at)) return;

  // Whatever else a message says, danger words come first: "cancel, I cannot breathe" is not a cancellation to be thanked for.
  const danger = dangerIn(m.body);
  if (danger !== "none") return emergency(db, c, p, danger, "their own words", "rules");

  const r = await triage(db, m.body, { offer: describe(offer), booking: describe(booking) }, c.chaos_llm_fail_rate);
  const it: Intent = r.intent;
  await trace(db, { clinicId: c.id, actor: "triage", kind: "intent", ms: r.meta.ms,
    summary: `${p.name.split(" ")[0]}: "${m.body.slice(0, 60)}" → ${it.intent}${it.time ? ` ${it.time}` : ""} (${r.source === "model" ? `model${"cached" in r.meta && r.meta.cached ? ", cached" : ""}` : `rules fallback: ${"error" in r.meta ? r.meta.error : ""}`}, ${Math.round(it.confidence * 100)}%)`,
    data: { ...it, source: r.source, attempts: r.meta.attempts } });

  const confident = it.confidence >= CONFIDENT;
  if (it.intent === "accept" && offer && confident) return claimOffer(db, offer.id);
  if (it.intent === "decline" && offer && confident) return declineOffer(db, offer.id);
  if (it.intent === "counter" && offer && it.time) {
    if (offer.status === "sent") return negotiate(db, offer.id, it.time);
    return claimOffer(db, offer.id); // no longer open: claimOffer replies "taken" or "expired" without booking
  }
  if (it.intent === "cancel" && booking && confident) {
    await cancelAppointment(db, c.id, booking.id);
    await send(db, c, p, "cancelled", when(c, booking.start, p.lang));
    return;
  }
  // Anything that is not a plain answer may be someone in pain, or someone running late: read it for that before a person gets it.
  const plain = it.intent === "confirm" && m.body.length <= 25;
  if (!plain && !(it.intent === "decline") && await helpInPain(db, c, p, m.body, booking?.start ?? null)) return;
  if (it.intent === "confirm" && booking && confident) {
    await send(db, c, p, "confirmed", when(c, booking.start, p.lang));
    return;
  }
  if (it.intent === "accept" && !offer) {
    await send(db, c, p, "unknown_offer");
  } else {
    await send(db, c, p, "handoff");
  }
  await trace(db, { clinicId: c.id, actor: "supervisor", kind: "handoff", summary: `Front desk: ${p.name.split(" ")[0]} ${it.gloss}`, data: { messageId: m.id } });
}

// ---------------------------------------------------------------- delivery and the worker loop

/** The simulated WhatsApp channel. A real adapter (WhatsApp Cloud API) would POST here and throw on 429/5xx. */
async function deliver(db: Db, messageId: string, failRate: number) {
  if (failRate && Math.random() < failRate / 2) throw new Error("channel 503 (injected)");
  await db.q("update messages set delivered = true where id = $1", [messageId]);
}

async function run(db: Db, job: Job) {
  const pl = job.payload as Record<string, string & number>;
  switch (job.kind) {
    case "inbound": return handleInbound(db, pl.messageId);
    case "wave": return runWave(db, pl.openingId, pl.wave);
    case "next_wave": return nextWave(db, pl.openingId, pl.wave);
    case "close": return closeOpening(db, pl.openingId, pl.why ?? "timer");
    case "think": return think(db, pl.caseId);
    case "wake": return void (await db.tx((t) => wakeCases(t, job.clinic_id!, pl.why, pl.caseId)));
    case "approval_timeout": return timeoutApproval(db, pl.caseId, Number(pl.version));
    case "consent_timeout": return timeoutConsent(db, pl.caseId, pl.start);
    case "ask_timeout": return timeoutAsk(db, pl.askId);
    case "deliver": {
      const c = job.clinic_id ? await getClinic(db, job.clinic_id) : null;
      return deliver(db, pl.messageId, c?.chaos_llm_fail_rate ?? 0);
    }
    default: throw new Error(`unknown job ${job.kind}`);
  }
}

/** Runs due jobs until none are left or the time budget is spent. Safe to call from many places at once. */
export async function drain(db: Db, o: { budgetMs?: number; clinicId?: string } = {}) {
  const until = Date.now() + (o.budgetMs ?? 5000);
  let done = 0, failed = 0;
  while (Date.now() < until) {
    const jobs = await claim(db, 10, o.clinicId);
    if (!jobs.length) break;
    for (const j of jobs) {
      try {
        await run(db, j);
        await finish(db, j.id);
        done++;
      } catch (e) {
        failed++;
        const msg = e instanceof Error ? e.message : String(e);
        console.error(`job ${j.kind} #${j.id} failed (attempt ${j.attempts})`, e);
        const final = await fail(db, j, msg);
        if (j.clinic_id) await trace(db, { clinicId: j.clinic_id, actor: "queue", kind: final ? "job_failed" : "job_retry",
          summary: `${j.kind} ${final ? "failed for good" : `failed (attempt ${j.attempts}), retrying`}: ${msg.slice(0, 80)}` });
      }
    }
  }
  return { done, failed };
}
