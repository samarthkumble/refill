import type { Db } from "./db";
import { must } from "./db";
import { dangerIn, needRules, readNeed, readNotes, readReply, readReplyRules, type MoveReply, type NoteAnswer, type NoteRead } from "./reader";
import { enqueue } from "./queue";
import { check, EMERGENCY, MAX_MOVES, solve, suits, type Booking, type Facts, type Limit, type Move, type Need, type Plan, type World } from "./solver";
import { addMin, at, fmtDay, fmtTime, local } from "./time";
import { dentistName, getClinic, getPatient, inQuietHours, openSlot, proc, send, trace, when, type Clinic, type Patient } from "./workflow";

/**
 * Making room for someone in pain on a full day.
 *
 *   message -> case -> the notes are read once -> code finds the plan that changes least -> questions to patients -> replies -> plan again if needed
 *   -> everyone agreed, the urgent patient included -> the dentist approves -> all bookings move in one transaction, or none do
 *
 * Events (a reply, a timeout, a freed slot) bump the case's version and queue a "think" job. A plan made on an older
 * version is thrown away, so two events at once can never act on stale facts.
 */

const HORIZON_DAYS = 5;      // how far ahead a moved visit may land
/** Who the smallest change left would have to ask; `free` means no note protects them, `unread` that the AI could not read the note. */
export type LastResort = { id: string; name: string; note: string; free: boolean; unread: boolean };
const DESK_NO = "The front desk said so", DESK_YES = "The front desk says it is fine to ask", UNREAD = "note not read yet";
const MAX_ROUNDS = 6;        // plans per case before a person takes over
const MAX_ASKED = 8;         // people asked per case, ever
const APPROVAL_MIN = 120;     // how long the dentist has to decide before everyone is let go
const CONSENT_MIN = 45;      // how long the urgent patient gets before a person calls them instead
const ANSWER_MIN = 15;       // how long a patient gets to answer before their visit is left alone
const OPEN = "09:00", CLOSE = "20:00";
const NEVER_MOVE: Record<string, string> = { rct: "root canals are not moved", extraction: "extractions are not moved" };

type StoredPlan = { urgent: { dentistId: string; start: string; end: string }; moves: { bookingId: string; dentistId: string; start: string; end: string }[]; cost: number };
export type Case = {
  id: string; clinic_id: string; patient_id: string; waitlist_id: string | null; procedure_code: string; dentist_id: string | null;
  latest: Date; words: string; status: string; plan: StoredPlan | null; facts: Facts; version: number; rounds: number;
  consent: "none" | "asked" | "yes"; consent_at: Date | null; consent_start: Date | null; consent_dentist: string | null; last_resort: LastResort[] | null;
};
type Ask = { id: string; case_id: string; appointment_id: string; patient_id: string; dentist_id: string; status: string; start: Date; end: Date; was_start: Date; sent_at: Date };
const LIVE = "('planning', 'asking', 'approval')";

const getCase = async (db: Db, id: string, lock = false) => must((await db.q<Case>(`select * from cases where id = $1 ${lock ? "for update" : ""}`, [id]))[0], "case");
const ASK = `select id, case_id, appointment_id, patient_id, dentist_id, status, lower(during) as start, upper(during) as "end", lower(was) as was_start, sent_at from asks`;
const asksOf = (db: Db, caseId: string) => db.q<Ask>(`${ASK} where case_id = $1 order by sent_at, id`, [caseId]);
const toPlan = (p: StoredPlan): Plan => ({
  urgent: { dentistId: p.urgent.dentistId, start: new Date(p.urgent.start), end: new Date(p.urgent.end) },
  moves: p.moves.map((m) => ({ ...m, start: new Date(m.start), end: new Date(m.end) })), cost: p.cost,
});
const say = (db: Db, c: { clinic_id: string; id: string }, actor: string, kind: string, summary: string, data: object = {}, ms?: number) =>
  trace(db, { clinicId: c.clinic_id, actor, kind, summary, data: { caseId: c.id, ...data }, ms });

// ---------------------------------------------------------------- the clinic as the solver sees it

export async function loadWorld(db: Db, c: Clinic, caseId: string | null, now = new Date()): Promise<World> {
  const today = local(now, c.tz).date;
  const closed = new Set((await db.q<{ d: string }>("select unnest(closed_on)::text as d from clinics where id = $1", [c.id])).map((r) => r.d));
  const days = Array.from({ length: HORIZON_DAYS + 7 }, (_, i) => local(addMin(at(today, "12:00", c.tz), i * 1440), c.tz).date)
    .filter((d) => at(d, CLOSE, c.tz) > now && !closed.has(d)).slice(0, HORIZON_DAYS);
  const end = at(days[days.length - 1], CLOSE, c.tz);
  const [dentists, rows, holds, slots] = await Promise.all([
    db.q<{ id: string; name: string; does: string[] | null }>("select id, name, does from dentists where clinic_id = $1 order by name", [c.id]),
    db.q<{ id: string; patient_id: string; name: string; dentist_id: string; code: string; proc: string; start: Date; end: Date; note: string; note_read: NoteRead | null; told: Limit[]; travel_min: number; moved: boolean; urgent: boolean; elsewhere: boolean; refused: boolean }>(
      `select a.id, a.patient_id, p.name, a.dentist_id, a.procedure_code as code, pr.name as proc, lower(a.during) as start, upper(a.during) as "end", a.note, a.note_read, a.told, a.urgent, p.travel_min,
              a.moved_at is not null as moved,
              exists (select 1 from asks k where k.appointment_id = a.id and k.status in ('sent', 'agreed') and k.case_id is distinct from $4::uuid) as elsewhere,
              exists (select 1 from asks k where k.appointment_id = a.id and k.status in ('declined', 'expired') and k.case_id is distinct from $4::uuid) as refused
       from appointments a join patients p on p.id = a.patient_id join procedures pr on pr.code = a.procedure_code
       where a.clinic_id = $1 and a.status = 'booked' and a.during && tstzrange($2::timestamptz, $3::timestamptz) order by lower(a.during), (select d.name from dentists d where d.id = a.dentist_id), a.id`,
      [c.id, now.toISOString(), end.toISOString(), caseId]),
    db.q<{ dentist_id: string; start: Date; end: Date }>(
      `select k.dentist_id, lower(k.during) as start, upper(k.during) as "end" from asks k join cases s on s.id = k.case_id
       where s.clinic_id = $1 and k.status in ('sent', 'agreed') and k.case_id is distinct from $2::uuid`, [c.id, caseId]),
    db.q<{ dentist_id: string; at: string; minutes: number }>("select dentist_id, at, minutes from emergency_slots where clinic_id = $1 order by at, dentist_id", [c.id]),
  ]);
  const kept = days.flatMap((d) => slots.map((x) => { const start = at(d, x.at, c.tz); return { dentistId: x.dentist_id, start, end: addMin(start, x.minutes) }; }))
    .filter((k) => k.start > now && !rows.some((r) => r.dentist_id === k.dentistId && r.start < k.end && k.start < r.end));
  return {
    now, tz: c.tz, open: OPEN, close: CLOSE, days, dentists,
    bookings: rows.map((r): Booking => ({
      id: r.id, patientId: r.patient_id, name: r.name, dentistId: r.dentist_id, code: r.code, proc: r.proc, start: r.start, end: r.end, note: r.note, travelMin: r.travel_min,
      leave: r.note_read?.leave ? r.note_read.because || "see the note" : null, noteLimits: r.note_read ? [...r.note_read.limits, ...r.told] : r.told.length ? r.told : undefined, unread: !!r.note && !r.note_read,
      fixed: NEVER_MOVE[r.code] ?? (r.urgent ? "room was just made for them" : r.refused ? "already said no to moving this visit" : r.moved ? "already moved once for someone else" : r.elsewhere ? "is being asked for another patient"
        : r.start.getTime() < now.getTime() + (r.travel_min + 60) * 60_000 ? "starts too soon to change" : null),
    })),
    holds: holds.map((h) => ({ dentistId: h.dentist_id, start: h.start, end: h.end })), kept,
  };
}

async function needOf(db: Db, s: Case, now: Date, code = s.procedure_code): Promise<Need> {
  const pr = await proc(db, code), p = await getPatient(db, s.patient_id);
  const [w] = s.waitlist_id ? await db.q<{ windows: Need["windows"] }>("select windows from waitlist where id = $1", [s.waitlist_id]) : [];
  return {
    patientId: s.patient_id, code: pr.code, minutes: pr.minutes, dentistId: code === EMERGENCY ? null : s.dentist_id, // whoever keeps the slot eases the pain
    earliest: addMin(now, Math.max(30, p.travel_min)), latest: s.latest,
    limits: s.facts.need, windows: w?.windows, notAt: s.facts.notAt?.map((x) => new Date(x).getTime()),
    prefer: s.consent !== "none" && s.consent_start && s.consent_dentist ? { dentistId: s.consent_dentist, start: s.consent_start } : null,
  };
}

/** A time the clinic keeps for emergencies, if one is free, suits the patient and is not on offer to someone else in pain. */
async function emergencySlot(db: Db, s: Case, w: World, need: Need) {
  if (!w.kept?.length) return null;
  const offered = await db.q<{ d: string; start: Date }>(`select consent_dentist as d, consent_start as start from cases where clinic_id = $1 and id <> $2 and status in ${LIVE} and consent <> 'none'`, [s.clinic_id, s.id]);
  return w.kept.filter((k) => k.start >= need.earliest && k.end <= need.latest && suits(need, k.start, k.end, w.tz)
    && !offered.some((o) => o.d === k.dentistId && o.start.getTime() === k.start.getTime()) && !w.bookings.some((b) => b.patientId === need.patientId && b.start < k.end && k.start < b.end))
    .sort((a, b) => a.start.getTime() - b.start.getTime())[0] ?? null;
}
/** What the patient came for, whatever short visit they are offered first. */
const treatment = async (db: Db, s: Case) => s.procedure_code !== EMERGENCY ? s.procedure_code
  : s.waitlist_id ? (await db.q<{ c: string }>("select procedure_code as c from waitlist where id = $1", [s.waitlist_id]))[0]?.c ?? "consult" : "consult";

// ---------------------------------------------------------------- starting and waking a case

/** Opens a case for a patient who needs to be seen by the end of the next clinic day. One live case per patient. */
export async function startCase(db: Db, clinicId: string, patientId: string, words: string, limits: Limit[] = []): Promise<string | null> {
  return db.tx(async (t) => {
    const c = await getClinic(t, clinicId), p = await getPatient(t, patientId);
    const [w] = await t.q<{ id: string; procedure_code: string; dentist_id: string | null }>(
      "select id, procedure_code, dentist_id from waitlist where patient_id = $1 and status = 'active' order by urgency desc, created_at limit 1", [patientId]);
    const now = new Date();
    const tomorrow = local(addMin(at(local(now, c.tz).date, "12:00", c.tz), 1440), c.tz).date;
    const rows = await t.q<{ id: string }>(
      `insert into cases (clinic_id, patient_id, waitlist_id, procedure_code, dentist_id, latest, words, facts) values ($1, $2, $3, $4, $5, $6, $7, $8)
       on conflict (patient_id) where (status in ${LIVE}) do nothing returning id`,
      [clinicId, patientId, w?.id ?? null, w?.procedure_code ?? "consult", w?.dentist_id ?? null, at(tomorrow, CLOSE, c.tz).toISOString(), words.slice(0, 600), JSON.stringify({ refused: [], limits: {}, need: limits, notAt: [] })]);
    if (!rows[0]) return null;
    const pr = await proc(t, w?.procedure_code ?? "consult");
    await say(t, { id: rows[0].id, clinic_id: clinicId }, "supervisor", "case", `${first(p.name)} is in pain and needs a ${pr.name.toLowerCase()} (${pr.minutes} min) by ${fmtDay(at(tomorrow, CLOSE, c.tz), c.tz)}. Looking for room`);
    await enqueue(t, { clinicId, kind: "think", payload: { caseId: rows[0].id }, dedupeKey: `think:${rows[0].id}:0` });
    return rows[0].id;
  });
}
const first = (n: string) => n.split(" ")[0];

async function bump(t: Db, s: Case, facts?: Facts) {
  const v = s.version + 1;
  await t.q("update cases set version = $2, facts = $3 where id = $1", [s.id, v, JSON.stringify(facts ?? s.facts)]);
  await enqueue(t, { clinicId: s.clinic_id, kind: "think", payload: { caseId: s.id }, dedupeKey: `think:${s.id}:${v}` });
}

/** Something changed in the clinic: every open case that is still looking gets to think again. */
export async function wakeCases(t: Db, clinicId: string, why: string, except: string | null = null): Promise<boolean> {
  const rows = await t.q<Case>("select * from cases where clinic_id = $1 and status in ('planning', 'asking') and id is distinct from $2::uuid order by id for update", [clinicId, except]);
  for (const s of rows) { await bump(t, s); await say(t, s, "supervisor", "wake", `Planning again: ${why}`); }
  return rows.length > 0;
}

/** A danger sign is never a scheduling question: hospital first, and a person calls. */
export async function emergency(db: Db, c: Clinic, p: Patient, sign: string, gloss: string, source: string, ms?: number) {
  await send(db, c, p, "emergency");
  await db.q("update cases set last_resort = null where patient_id = $1 and status = 'failed' and last_resort is not null", [p.id]); // from here on a person calls, no search
  await say(db, { clinic_id: c.id, id: "" }, "supervisor", "emergency", `Front desk, call ${first(p.name)} now: ${sign.replace("_", " ")} (${gloss}). Told to go to hospital; nothing was booked`, { source, patientId: p.id, patient: first(p.name), sign }, ms);
}

/** A message that is not a plain answer: is it pain, danger, or someone running late? Returns true if handled here. */
export async function helpInPain(db: Db, c: Clinic, p: Patient, text: string, bookingStart: Date | null): Promise<boolean> {
  const r = await readNeed(db, text, c.chaos_llm_fail_rate);
  const n = r.ok ? r.value : needRules(text);
  if (n.danger === "none") n.danger = dangerIn(text); // code looks too, whatever the model said
  const src = r.ok ? "model" : "rules";
  const base = { clinic_id: c.id, id: "" };
  if (n.danger !== "none") { await emergency(db, c, p, n.danger, n.gloss, src, r.ms); return true; }
  if (n.late_minutes && n.late_minutes > 0) {
    await send(db, c, p, "handoff");
    await say(db, base, "supervisor", "handoff", `Front desk: ${first(p.name)} will be about ${Math.round(n.late_minutes)} min late`, { source: src }, r.ms);
    return true;
  }
  if (!n.pain) return false;
  await say(db, base, "triage", "pain", `${first(p.name)}: "${text.slice(0, 60)}" → in pain (${src})`, { gloss: n.gloss, source: src }, r.ms);
  if (bookingStart && bookingStart.getTime() - Date.now() < 36 * 3_600_000) return false; // already seen soon: a person decides
  const lim: Limit = { from: n.from ?? undefined, to: n.to ?? undefined };
  const id = await startCase(db, c.id, p.id, text, lim.from || lim.to ? [lim] : []);
  if (!id) await send(db, c, p, "handoff");
  return true;
}

// ---------------------------------------------------------------- thinking: read the notes, find the kindest plan, ask

const moveKey = (m: { bookingId: string; dentistId: string; start: Date | string }) => `${m.bookingId}|${m.dentistId}|${new Date(m.start).toISOString()}`;

export async function think(db: Db, caseId: string) {
  const s = await getCase(db, caseId);
  if (s.status !== "planning" && s.status !== "asking") return;
  const c = await getClinic(db, s.clinic_id), p = await getPatient(db, s.patient_id);
  const now = new Date();
  const asks = await asksOf(db, s.id);
  if (s.latest <= addMin(now, 30)) return giveUp(db, s, "the time ran out");
  if (s.rounds >= MAX_ROUNDS || new Set(asks.map((a) => a.patient_id)).size >= MAX_ASKED) return giveUp(db, s, "enough people have been asked");

  const w = await loadWorld(db, c, s.id, now);
  // First the times the clinic keeps for emergencies: then nobody has to be asked, and no note has to be read.
  const urgentNeed = await needOf(db, s, now, EMERGENCY), slot = await emergencySlot(db, s, w, urgentNeed);
  if (slot) {
    const plan: Plan = { urgent: slot, moves: [], cost: 0 };
    const bad = check(w, urgentNeed, s.facts, plan);
    if (!bad.length) {
      await say(db, s, "matcher", "search", `The emergency slot on ${fmtDay(slot.start, c.tz)} at ${fmtTime(slot.start, c.tz)} is free, so nobody has to be asked to move`);
      return applyPlan(db, s, c, p, plan, s.facts, "", EMERGENCY);
    }
    await say(db, s, "guard", "refused", `Emergency slot not used: ${bad.join("; ")}`);
  }
  const code = await treatment(db, s), need = await needOf(db, s, now, code);
  const byId = new Map(w.bookings.map((b) => [b.id, b]));
  const key = new Map(w.bookings.map((b, i) => [b.id, `B${i + 1}`]));
  const agreed: Move[] = asks.filter((a) => a.status === "agreed").map((a) => ({ bookingId: a.appointment_id, dentistId: a.dentist_id, start: a.start, end: a.end }));
  const t = (d: Date) => `${fmtDay(d, c.tz)} ${fmtTime(d, c.tz)}`;

  const facts = s.facts;
  const label = (b: Booking) => `${first(b.name)} (${b.leave})`;

  // The notes are read once, together, and kept as facts on the booking. A note nobody could read protects its patient.
  const unread = w.bookings.filter((b) => b.unread && !b.fixed);
  if (unread.length) {
    const r = await readNotes(db, { days: w.days.map((d) => `${d} = ${fmtDay(at(d, "12:00", c.tz), c.tz)}`).join(", "),
      notes: unread.map((b) => ({ key: key.get(b.id)!, visit: `${first(b.name)}, ${b.proc}, ${t(b.start)}`, note: b.note })) }, c.chaos_llm_fail_rate);
    const got = new Map<string, NoteAnswer>();
    for (const n of r.ok ? r.value.notes : []) if (got.get(n.booking)?.verdict !== "leave_alone") got.set(n.booking, n); // two answers for one note: the careful one wins
    for (const b of unread) {
      const n = got.get(key.get(b.id)!);
      if (!n) { b.leave = UNREAD; continue; }
      const l: Limit = { days: n.days.filter((d) => w.days.includes(d)), from: HHMM(n.from), to: HHMM(n.to) };
      const known = l.days!.length || l.from || l.to;
      // Hours or dates we cannot use, or "only at certain times" without a time: then nobody asks them.
      const unusable = (n.from && !l.from) || (n.to && !l.to) || (n.days.length && !l.days!.length) || (n.verdict === "ask_only_at_those_times" && !known);
      const read: NoteRead = { leave: n.verdict === "leave_alone" || !!unusable, because: n.because.trim().slice(0, 80).replace(/[\s.]+$/, "") || "see the note", limits: known ? [l] : [] };
      b.leave = read.leave ? read.because : null; b.noteLimits = [...read.limits, ...(b.noteLimits ?? [])];
      await db.q("update appointments set note_read = $2 where id = $1", [b.id, JSON.stringify(read)]);
    }
    await say(db, s, "reader", "notes", r.ok ? `Read ${unread.length} front-desk notes. Leaves alone ${unread.filter((b) => b.leave).map(label).join(", ") || "nobody"}`
      : `The AI could not read the notes (${r.error}), so everyone with a note is left alone`, { source: r.ok ? "model" : "rules" }, r.ms);
  }

  const t0 = Date.now();
  const plans = solve(w, need, facts, { agreed }), solverMs = Date.now() - t0;
  // Nothing left that respects the notes. A person may still decide to ask someone we left alone, so say who that would be.
  // Someone the front desk itself has ruled out stays out.
  const lastResort = (): LastResort[] => {
    const open = { ...w, bookings: w.bookings.map((b) => ({ ...b, leave: b.leave === DESK_NO ? b.leave : null })) };
    const [x] = solve(open, need, facts, { agreed, top: 1 });
    const who = x?.moves.map((m) => byId.get(m.bookingId)!).map((b) => ({ id: b.id, name: first(b.name), note: b.note ?? "", free: !b.leave, unread: b.leave === UNREAD })) ?? [];
    return who.some((b) => !b.free) ? who : [];
  };
  if (!plans.length) {
    const who = lastResort(), names = (free: boolean) => who.filter((b) => b.free === free);
    return giveUp(db, s, who.length ? `no way is left that respects the notes. The smallest change would mean asking ${names(false).map((b) => `${b.name}${b.note ? ` (${b.note})` : ""}`).join(" and ")}${names(true).length ? `, and also ${names(true).map((b) => b.name).join(" and ")}` : ""}, which is your decision`
      : "no way to make room without breaking someone's limits", facts, who);
  }
  const resume = inQuietHours(c, now);
  if (resume && plans[0].moves.length) { // nobody is woken up to be asked a favour; a time that is simply free can still be offered
    if (s.rounds === 0) await send(db, c, p, "urgent_night", { time: fmtTime(resume, c.tz, p.lang) });
    await say(db, s, "supervisor", "quiet_hours", `Quiet hours: ${first(p.name)} knows, and the others are asked from ${fmtTime(resume, c.tz)}`);
    await enqueue(db, { clinicId: c.id, kind: "think", payload: { caseId: s.id }, runAt: resume, dedupeKey: `think:${s.id}:${s.version}:quiet` });
    return;
  }
  await say(db, s, "matcher", "search", `${plans.length > 3 ? "4 or more ways" : plans.length > 1 ? `${plans.length} ways` : "1 way"} to make room; the best asks ${plans[0].moves.length || "nobody"}`, { plans: plans.length, solverMs }, solverMs);

  const chosen = plans[0]; // the cheapest: people asked, how far each visit shifts, and how long the urgent patient waits
  const why = plans.length > 1 ? "Of the ways that respect every note and answer, this one changes the least for everyone together." : "It is the only way that respects everyone's notes and answers.";
  const bad = check(w, need, facts, chosen);
  if (bad.length) { await say(db, s, "guard", "refused", `Plan refused: ${bad.join("; ")}`); return giveUp(db, s, "the plan broke a rule", facts); }
  await applyPlan(db, s, c, p, chosen, facts, why, code);
}
const HHMM = (x: string | null) => { const t = x?.trim().padStart(5, "0"); return t && /^([01]\d|2[0-3]):[0-5]\d$/.test(t) ? t : undefined; }; // "9:30" is 09:30

/** Sends the plan's questions, keeps answers that still count, and releases people who are no longer needed. */
async function applyPlan(db: Db, s: Case, c: Clinic, p: Patient, plan: Plan, facts: Facts, why: string, code: string) {
  await db.tx(async (t) => {
    const cur = await getCase(t, s.id, true);
    if (cur.version !== s.version || (cur.status !== "planning" && cur.status !== "asking")) return; // something happened meanwhile: that event thinks again
    const live = (await asksOf(t, s.id)).filter((a) => a.status === "sent" || a.status === "agreed");
    const wanted = new Set(plan.moves.map(moveKey));
    const keep = new Set<string>();
    for (const a of live) {
      const k = moveKey({ bookingId: a.appointment_id, dentistId: a.dentist_id, start: a.start });
      if (wanted.has(k)) { keep.add(k); continue; }
      await t.q("update asks set status = 'withdrawn' where id = $1", [a.id]);
      if (plan.moves.some((m) => m.bookingId === a.appointment_id)) continue; // a new question follows
      const q = await getPatient(t, a.patient_id);
      await send(t, c, q, "move_keep", when(c, a.was_start, q.lang));
    }
    const names: string[] = [];
    for (const m of plan.moves) {
      if (keep.has(moveKey(m))) continue;
      const [b] = await t.q<{ patient_id: string; dentist_id: string; code: string; start: Date; end: Date }>(
        `select patient_id, dentist_id, procedure_code as code, lower(during) as start, upper(during) as "end" from appointments where id = $1 and status = 'booked'`, [m.bookingId]);
      if (!b) throw new Error("booking not found while asking"); // retried by the queue with fresh facts
      const q = await getPatient(t, b.patient_id), pr = await proc(t, b.code), o = when(c, b.start, q.lang);
      const exp = addMin(new Date(), ANSWER_MIN);
      const [k] = await t.q<{ id: string }>(
        `insert into asks (case_id, appointment_id, patient_id, dentist_id, was, during, expires_at, was_dentist_id)
         values ($1, $2, $3, $4, tstzrange($5::timestamptz, $6::timestamptz, '[)'), tstzrange($7::timestamptz, $8::timestamptz, '[)'), $9, $10) returning id`,
        [s.id, m.bookingId, q.id, m.dentistId, b.start.toISOString(), b.end.toISOString(), m.start.toISOString(), m.end.toISOString(), exp.toISOString(), b.dentist_id]);
      await send(t, c, q, "move_ask", { proc: pr.name, dentist: await dentistName(t, m.dentistId), ...when(c, m.start, q.lang), oldDay: o.day, oldTime: o.time });
      await enqueue(t, { clinicId: c.id, kind: "ask_timeout", payload: { askId: k.id }, runAt: exp, dedupeKey: `ask:${k.id}` });
      if (c.demo) await t.q("update patients set playable = true where id = $1", [q.id]); // the visitor plays whoever is asked
      names.push(`${first(q.name)} (${fmtDay(b.start, c.tz)} ${fmtTime(b.start, c.tz)} → ${fmtDay(m.start, c.tz)} ${fmtTime(m.start, c.tz)})`);
    }
    const waiting = names.length + live.filter((a) => a.status === "sent" && keep.has(moveKey({ bookingId: a.appointment_id, dentistId: a.dentist_id, start: a.start }))).length;
    const stored: StoredPlan = { urgent: { dentistId: plan.urgent.dentistId, start: plan.urgent.start.toISOString(), end: plan.urgent.end.toISOString() },
      moves: plan.moves.map((m) => ({ bookingId: m.bookingId, dentistId: m.dentistId, start: m.start.toISOString(), end: m.end.toISOString() })), cost: plan.cost };
    // The urgent patient is asked as well: this is their time, not ours to assume.
    const sameTime = cur.consent !== "none" && cur.consent_dentist === plan.urgent.dentistId && cur.consent_start?.getTime() === plan.urgent.start.getTime();
    if (!sameTime) {
      await t.q("update cases set consent = 'asked', consent_at = now(), consent_start = $2, consent_dentist = $3 where id = $1", [s.id, plan.urgent.start.toISOString(), plan.urgent.dentistId]);
      await send(t, c, p, plan.moves.length ? "urgent_ask" : code === EMERGENCY ? "urgent_slot" : "urgent_free", { dentist: await dentistName(t, plan.urgent.dentistId), ...when(c, plan.urgent.start, p.lang) });
      await enqueue(t, { clinicId: c.id, kind: "consent_timeout", payload: { caseId: s.id, start: plan.urgent.start.toISOString() }, runAt: addMin(new Date(), CONSENT_MIN), dedupeKey: `consent:${s.id}:${s.version}` });
    }
    const ready = !waiting && sameTime && cur.consent === "yes";
    await t.q("update cases set status = $2, plan = $3, facts = $4, procedure_code = $5, rounds = rounds + 1 where id = $1", [s.id, ready ? "approval" : "asking", JSON.stringify(stored), JSON.stringify(facts), code]);
    if (code !== EMERGENCY) await slotFree(t, cur);
    if (names.length) await say(t, s, "outreach", "asked", `Plan ${cur.rounds + 1}: ${first(p.name)} at ${fmtTime(plan.urgent.start, c.tz)}. Asking ${names.join(", ")}`, { why });
    if (ready) await readyForDentist(t, s, c, p, plan);
  });
}

async function readyForDentist(t: Db, s: Case, c: Clinic, p: Patient, plan: Plan) {
  await enqueue(t, { clinicId: c.id, kind: "approval_timeout", payload: { caseId: s.id, version: s.version }, runAt: addMin(new Date(), APPROVAL_MIN), dedupeKey: `approve:${s.id}:${s.version}` });
  await say(t, s, "supervisor", "approval", `${plan.moves.length ? `Everyone agreed. ` : `${first(p.name)} agreed. `}Waiting for the dentist to approve: ${first(p.name)} at ${fmtDay(plan.urgent.start, c.tz)} ${fmtTime(plan.urgent.start, c.tz)}`);
}

/** Everyone, the urgent patient included, has said yes to the plan as it stands: now it is the dentist's turn. */
async function maybeReady(t: Db, caseId: string) {
  const s = await getCase(t, caseId, true);
  if (s.status !== "asking" || !s.plan || s.consent !== "yes" || s.consent_start?.toISOString() !== s.plan.urgent.start || s.consent_dentist !== s.plan.urgent.dentistId) return;
  const yes = new Set((await asksOf(t, s.id)).filter((a) => a.status === "agreed").map((a) => moveKey({ bookingId: a.appointment_id, dentistId: a.dentist_id, start: a.start })));
  if (!s.plan.moves.every((m) => yes.has(moveKey(m)))) return;
  await t.q("update cases set status = 'approval' where id = $1", [s.id]);
  await readyForDentist(t, s, await getClinic(t, s.clinic_id), await getPatient(t, s.patient_id), toPlan(s.plan));
}

/** The urgent patient answers the time we asked them about. Returns false when the message is about something else. */
export async function handleUrgentReply(db: Db, c: Clinic, p: Patient, text: string, at_: Date): Promise<boolean> {
  const [s0] = await db.q<Case>(`select * from cases where patient_id = $1 and status in ${LIVE} and consent <> 'none' and consent_at <= $2::timestamptz`, [p.id, at_.toISOString()]);
  if (!s0?.consent_start) return false;
  const { v, r, lim, hasLimit, sure } = await readAnswer(db, c, text, s0.consent_start, null);
  if (v.danger !== "none") {
    await emergency(db, c, p, v.danger, v.gloss, r.ok ? "model" : "rules", r.ms);
    await db.tx(async (x) => { const s = await getCase(x, s0.id, true); if (["planning", "asking", "approval"].includes(s.status)) await close(x, s, "cancelled"); });
    return true;
  }
  return db.tx(async (x) => {
    const s = await getCase(x, s0.id, true);
    if (!["planning", "asking", "approval"].includes(s.status) || !s.consent_start) return false;
    const w = when(c, s.consent_start, p.lang);
    const note = (sum: string) => say(x, s, "triage", "reply", `${first(p.name)}: "${text.slice(0, 60)}" → ${sum} (${r.ok ? "model" : "rules fallback"}, ${Math.round(v.confidence * 100)}%)`, { ...v, source: r.ok ? "model" : "rules" }, r.ms);
    if (v.answer === "cancel" && sure) {
      await note("no longer needs the urgent visit"); await close(x, s, "cancelled");
      await send(x, c, p, "handoff");
      return true;
    }
    if (v.answer === "yes" && sure && !hasLimit && !v.unmet) {
      await note(`agrees to ${fmtDay(s.consent_start, c.tz)} at ${fmtTime(s.consent_start, c.tz)}`);
      await x.q("update cases set consent = 'yes' where id = $1", [s.id]);
      await send(x, c, p, "urgent_wait", w);
      await maybeReady(x, s.id);
      return true;
    }
    if (v.answer === "question" || v.answer === "other" || !sure) {
      await note("unclear or a question: the front desk helps"); await send(x, c, p, "handoff");
      return true;
    }
    const facts: Facts = { ...s.facts, need: hasLimit ? [...(s.facts.need ?? []), lim] : s.facts.need, notAt: [...(s.facts.notAt ?? []), s.consent_start.toISOString()] };
    await note(hasLimit ? `needs another time: ${words(lim)}` : "that time does not suit them");
    await x.q("update cases set status = 'planning', consent = 'none' where id = $1", [s.id]);
    await bump(x, s, facts);
    return true;
  });
}

/** The dentist has not decided: people who said yes are not kept waiting for ever. */
export async function timeoutApproval(db: Db, caseId: string, version: number) {
  await db.tx(async (t) => {
    const s = await getCase(t, caseId, true);
    if (s.status !== "approval" || s.version !== version) return;
    await close(t, s, "failed");
    const p = await getPatient(t, s.patient_id);
    await send(t, await getClinic(t, s.clinic_id), p, "urgent_no");
    await say(t, s, "supervisor", "failed", `Nobody approved the plan in ${APPROVAL_MIN / 60} hours, so everyone keeps their visit. Front desk, please call ${first(p.name)}`);
  });
}

/** The urgent patient has not answered: a person calls, and the others are let go. */
export async function timeoutConsent(db: Db, caseId: string, start: string) {
  const s = await getCase(db, caseId);
  if (s.consent !== "asked" || s.consent_start?.toISOString() !== new Date(start).toISOString()) return;
  await giveUp(db, s, "they did not answer the time we offered");
}

async function giveUp(db: Db, s: Case, why: string, facts?: Facts, who: LastResort[] = []) {
  await db.tx(async (t) => {
    const cur = await getCase(t, s.id, true);
    if (cur.version !== s.version || !["planning", "asking"].includes(cur.status)) return;
    await close(t, cur, "failed", facts);
    await t.q("update cases set last_resort = $2, procedure_code = $3 where id = $1", [s.id, who.length ? JSON.stringify(who) : null, await treatment(t, cur)]);
    const c = await getClinic(t, s.clinic_id), p = await getPatient(t, s.patient_id);
    await send(t, c, p, "urgent_no");
    await say(t, s, "supervisor", "failed", `Front desk, please call ${first(p.name)}: ${why}. Nobody's booking changed`);
  });
}

/** Whoever had the emergency slot on offer no longer does: another patient in pain may be able to use it. A job, so no two cases wait for each other's lock. */
async function slotFree(t: Db, s: Case) {
  if (s.procedure_code === EMERGENCY) await enqueue(t, { clinicId: s.clinic_id, kind: "wake", payload: { caseId: s.id, why: "an emergency slot is free again" }, dedupeKey: `wake:${s.id}:${s.version}` });
}

/** Ends a case without moving anyone, and tells everyone who was asked that their visit stays. */
async function close(t: Db, s: Case, status: "failed" | "cancelled", facts?: Facts) {
  const c = await getClinic(t, s.clinic_id);
  for (const a of await asksOf(t, s.id)) if (a.status === "sent" || a.status === "agreed") {
    const q = await getPatient(t, a.patient_id);
    await t.q("update asks set status = 'withdrawn' where id = $1", [a.id]);
    await send(t, c, q, "move_keep", when(c, a.was_start, q.lang));
  }
  await t.q("update cases set status = $2, facts = $3, version = version + 1, closed_at = now() where id = $1", [s.id, status, JSON.stringify(facts ?? s.facts)]);
  await slotFree(t, s);
}

// ---------------------------------------------------------------- replies from the people we asked

/** The question a message may be answering: the latest one sent before the message arrived. */
export async function askFor(db: Db, patientId: string, before: Date): Promise<Ask | null> {
  const [a] = await db.q<Ask>(`${ASK} where patient_id = $1 and sent_at <= $2::timestamptz and sent_at > $2::timestamptz - interval '1 day' and status <> 'withdrawn' order by sent_at desc limit 1`, [patientId, before.toISOString()]);
  return a && ["sent", "agreed", "conditional", "expired"].includes(a.status) ? a : null;
}

const words = (l: Limit) => [l.days?.length ? `on ${l.days.join(", ")}` : "", l.from ? `from ${l.from}` : "", l.to ? `done by ${l.to}` : ""].filter(Boolean).join(", ");

/** One reading of an answer to "does this time suit you?", used for everyone we ask. Danger words are checked by code as well. */
async function readAnswer(db: Db, c: Clinic, text: string, asked: Date, was: Date | null) {
  const now = new Date();
  const days = Array.from({ length: HORIZON_DAYS + 1 }, (_, i) => addMin(at(local(now, c.tz).date, "12:00", c.tz), i * 1440)).map((d) => `${local(d, c.tz).date} = ${fmtDay(d, c.tz)}`).join(", ");
  const t = (d: Date) => `${fmtDay(d, c.tz)} at ${fmtTime(d, c.tz)}`;
  const r = await readReply(db, { text, asked: t(asked), current: was ? t(was) : "none", today: fmtDay(now, c.tz), days }, c.chaos_llm_fail_rate);
  const v: MoveReply = r.ok ? { ...r.value } : readReplyRules(text);
  if (v.danger === "none") v.danger = dangerIn(text);
  const lim: Limit = { days: v.days.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)), from: HHMM(v.from), to: HHMM(v.to) };
  // a condition we cannot turn into a time is not a yes: a person has to look
  const lost = (v.from && !lim.from) || (v.to && !lim.to) || (v.days.length && !lim.days!.length);
  return { v, r, lim, hasLimit: !!(lim.days!.length || lim.from || lim.to), sure: v.confidence >= 0.6 && !lost };
}

/** Returns false when the message is not about our question, so the normal triage reads it. */
export async function handleAskReply(db: Db, c: Clinic, p: Patient, ask: Ask, text: string): Promise<boolean> {
  const t = (d: Date) => `${fmtDay(d, c.tz)} at ${fmtTime(d, c.tz)}`;
  const { v, r, lim, hasLimit, sure } = await readAnswer(db, c, text, ask.start, ask.was_start);
  if (v.answer === "cancel" && sure && v.danger === "none") return false; // they are cancelling the visit itself: the normal flow does that, and frees the time
  if (v.danger !== "none") await emergency(db, c, p, v.danger, v.gloss, r.ok ? "model" : "rules", r.ms);

  return db.tx(async (x) => {
    const s = await getCase(x, ask.case_id, true);
    const [a] = await x.q<Ask>(`${ASK} where id = $1`, [ask.id]);
    if (!["planning", "asking", "approval"].includes(s.status)) return v.danger !== "none";
    const o = when(c, a.was_start, p.lang), old = { oldDay: o.day, oldTime: o.time }, n = when(c, a.start, p.lang);
    const note = (kind: string, sum: string) => say(x, s, "triage", kind, `${first(p.name)}: "${text.slice(0, 60)}" → ${sum} (${r.ok ? "model" : "rules fallback"}, ${Math.round(v.confidence * 100)}%)`, { ...v, source: r.ok ? "model" : "rules" }, r.ms);
    const respond = (status: string) => x.q("update asks set status = $2, responded_at = now() where id = $1", [a.id, status]);

    if (v.danger !== "none") { // their own health comes first: we stop asking them, and their visit stays
      if (a.status === "sent" || a.status === "agreed") {
        await respond("declined");
        await x.q("update cases set status = 'planning' where id = $1", [s.id]);
        await bump(x, s, { ...s.facts, refused: [...new Set([...s.facts.refused, a.appointment_id])] });
      }
      return true;
    }
    if (v.answer === "yes" && sure && !hasLimit && !v.unmet) {
      if (a.status === "agreed") { await note("reply", "agrees (again)"); return true; }
      if (a.status !== "sent") { await note("reply", "agrees, but we are no longer asking"); await send(x, c, p, "move_keep", o); return true; }
      await respond("agreed");
      await note("reply", `agrees to ${t(a.start)}`);
      await send(x, c, p, "move_wait", old);
      await maybeReady(x, s.id);
      return true;
    }
    if (v.answer === "question" || v.answer === "other" || !sure) {
      if (v.answer === "question" && a.status === "sent") { await note("reply", "asks why; the choice is theirs"); await send(x, c, p, "move_why", { ...old, ...n }); return true; }
      if (a.status !== "sent") return false; // not about our question any more
      await note("reply", "unclear, still waiting"); await send(x, c, p, "move_why", { ...old, ...n });
      return true;
    }
    // a no, a condition, or a change of mind after a yes
    const facts: Facts = { ...s.facts, refused: [...s.facts.refused], limits: { ...s.facts.limits } };
    const cond = (v.answer === "conditional" || hasLimit) && hasLimit && !v.unmet;
    if (cond) {
      facts.limits[a.appointment_id] = [...(facts.limits[a.appointment_id] ?? []), lim];
      await x.q("update appointments set told = told || $2::jsonb where id = $1", [a.appointment_id, JSON.stringify([lim])]); // remembered for the next urgent patient too
    }
    else if (!facts.refused.includes(a.appointment_id)) facts.refused.push(a.appointment_id);
    await respond(cond ? "conditional" : "declined");
    await note("reply", cond ? `can move, but only ${words(lim)}` : v.unmet ? `wants something we cannot promise: ${v.gloss}` : "says no");
    await send(x, c, p, cond ? "move_noted" : "declined_keep", old);
    await x.q("update cases set status = 'planning' where id = $1", [s.id]);
    await bump(x, s, facts);
    return true;
  });
}

/** No answer in time counts as a no: silence is never consent. */
export async function timeoutAsk(db: Db, askId: string) {
  await db.tx(async (t) => {
    const [k] = await t.q<{ case_id: string }>("select case_id from asks where id = $1", [askId]);
    if (!k) return;
    const s = await getCase(t, k.case_id, true);
    const [a] = await t.q<Ask>(`${ASK} where id = $1`, [askId]);
    if (a.status !== "sent" || !["planning", "asking"].includes(s.status)) return;
    await t.q("update asks set status = 'expired', responded_at = now() where id = $1", [a.id]);
    const c = await getClinic(t, s.clinic_id), p = await getPatient(t, a.patient_id);
    await send(t, c, p, "move_keep", when(c, a.was_start, p.lang));
    await say(t, s, "supervisor", "no_reply", `${first(p.name)} did not answer in time: their visit stays`);
    await t.q("update cases set status = 'planning' where id = $1", [s.id]);
    await bump(t, s, { ...s.facts, refused: [...new Set([...s.facts.refused, a.appointment_id])] });
  });
}

// ---------------------------------------------------------------- the dentist's decision

class Stale extends Error {}

/**
 * The only place a booking moves. One transaction: every rule is checked again on fresh data, everyone moves and the
 * urgent patient is booked, or nothing happens at all. The database's no-overlap constraints have the last word.
 */
export async function approveCase(db: Db, clinicId: string, caseId: string): Promise<{ result: "done" | "not_ready" | "replanning"; why?: string }> {
  try {
    return await db.tx(async (t) => {
      const s = await getCase(t, caseId, true);
      if (s.clinic_id !== clinicId) throw new Error("case not found");
      if (s.status !== "approval" || !s.plan) return { result: "not_ready" as const };
      const c = await getClinic(t, clinicId), p = await getPatient(t, s.patient_id), plan = toPlan(s.plan), pr = await proc(t, s.procedure_code);
      const ids = plan.moves.map((m) => m.bookingId).sort();
      if (ids.length) await t.q("select id from appointments where id = any($1::uuid[]) order by id for update", [ids]);
      const now = new Date();
      const yes = (await asksOf(t, s.id)).filter((a) => a.status === "agreed");
      const w = await loadWorld(t, c, s.id, now), need = await needOf(t, s, now);
      const bad = check(w, need, s.facts, plan);
      for (const m of plan.moves) { // consent: a yes to exactly this move, for the visit as it still stands
        const a = yes.find((k) => k.appointment_id === m.bookingId && k.dentist_id === m.dentistId && k.start.getTime() === m.start.getTime());
        const b = w.bookings.find((x) => x.id === m.bookingId);
        if (!a) bad.push("someone has not agreed to their move");
        else if (b && b.start.getTime() !== a.was_start.getTime()) bad.push(`${b.name}'s visit changed after they agreed`);
      }
      if (s.consent !== "yes" || s.consent_start?.getTime() !== plan.urgent.start.getTime() || s.consent_dentist !== plan.urgent.dentistId) bad.push(`${first(p.name)} has not said yes to this time`);
      if (bad.length) throw new Stale(bad.join("; "));

      // Step everyone out, then in: moving them one by one could make two people overlap for a moment.
      if (ids.length) await t.q("update appointments set status = 'cancelled' where id = any($1::uuid[])", [ids]);
      for (const m of plan.moves) await t.q(
        "update appointments set status = 'booked', dentist_id = $2, during = tstzrange($3::timestamptz, $4::timestamptz, '[)'), moved_at = now() where id = $1",
        [m.bookingId, m.dentistId, m.start.toISOString(), m.end.toISOString()]);
      await t.q(
        `insert into appointments (clinic_id, dentist_id, patient_id, procedure_code, during, source, urgent)
         values ($1, $2, $3, $4, tstzrange($5::timestamptz, $6::timestamptz, '[)'), 'refill', true)`,
        [clinicId, plan.urgent.dentistId, p.id, s.procedure_code, plan.urgent.start.toISOString(), plan.urgent.end.toISOString()]);
      for (const a of yes) {
        const q = await getPatient(t, a.patient_id), b = w.bookings.find((x) => x.id === a.appointment_id)!;
        await t.q("update asks set status = 'moved' where id = $1", [a.id]);
        await send(t, c, q, "move_done", { proc: b.proc, dentist: await dentistName(t, a.dentist_id), ...when(c, a.start, q.lang) });
      }
      await send(t, c, p, "urgent_booked", { proc: pr.name, dentist: await dentistName(t, plan.urgent.dentistId), ...when(c, plan.urgent.start, p.lang) });
      await t.q("update cases set status = 'done', closed_at = now(), version = version + 1 where id = $1", [s.id]);
      if (s.waitlist_id && s.procedure_code !== EMERGENCY) { // after an emergency visit they still wait for the treatment itself
        const [wl] = await t.q<{ current_appointment_id: string | null }>("update waitlist set status = 'booked' where id = $1 returning current_appointment_id", [s.waitlist_id]);
        if (wl?.current_appointment_id) {
          const [old] = await t.q<{ id: string; dentist_id: string; start: Date; end: Date; procedure_code: string }>(
            `update appointments set status = 'cancelled' where id = $1 and status = 'booked' returning id, dentist_id, lower(during) as start, upper(during) as "end", procedure_code`, [wl.current_appointment_id]);
          if (old) await openSlot(t, c, old, "moved_up");
        }
      }
      await say(t, s, "supervisor", "done", `Done in one step: ${first(p.name)} is booked${plan.moves.length ? ` and ${plan.moves.length} visit${plan.moves.length > 1 ? "s" : ""} moved` : ""}. Nobody was moved without saying yes`, { moves: plan.moves.length });
      return { result: "done" as const };
    });
  } catch (e) {
    const err = e as { code?: string; message?: string };
    if (!(e instanceof Stale) && err.code !== "23P01" && err.code !== "40P01") throw e;
    const why = e instanceof Stale ? e.message : "someone else took one of the times";
    await db.tx(async (t) => {
      const s = await getCase(t, caseId, true);
      if (s.status !== "approval") return;
      await say(t, s, "guard", "rolled_back", `Nothing moved: ${why}. Planning again`);
      await t.q("update cases set status = 'planning' where id = $1", [s.id]);
      await bump(t, s);
    });
    return { result: "replanning", why };
  }
}

/**
 * The front desk knows better than any note. "Do not ask them" or "fine to ask" for one visit: it replaces what the AI
 * read, stays with the visit, and a question that is already out is taken back.
 */
export async function deskSays(db: Db, clinicId: string, appointmentId: string, ask: boolean) {
  return db.tx(async (t) => {
    const cases = await t.q<Case>(`select * from cases where clinic_id = $1 and status in ${LIVE} order by id for update`, [clinicId]);
    const [a] = await t.q<{ name: string; note_read: NoteRead | null }>(
      "select p.name, a.note_read from appointments a join patients p on p.id = a.patient_id where a.id = $1 and a.clinic_id = $2 and a.status = 'booked' for update of a", [appointmentId, clinicId]);
    if (!a) throw new Error("visit not found");
    const read: NoteRead = { leave: !ask, because: ask ? DESK_YES : DESK_NO, limits: a.note_read?.limits ?? [], by: "desk" };
    await t.q("update appointments set note_read = $2 where id = $1", [appointmentId, JSON.stringify(read)]);
    await say(t, { clinic_id: clinicId, id: cases[0]?.id ?? "" }, "receptionist", "desk", `The front desk decides: ${ask ? "it is fine to ask" : "do not ask"} ${first(a.name)}`);
    for (const s of cases) {
      const out = (await asksOf(t, s.id)).some((k) => k.appointment_id === appointmentId && (k.status === "sent" || k.status === "agreed"));
      if (s.status === "planning" || (!ask && out)) { // saying "fine to ask" never disturbs people who are already answering
        if (s.status !== "planning") await t.q("update cases set status = 'planning' where id = $1", [s.id]);
        await bump(t, s);
      }
    }
    return { ok: true };
  });
}

/** The notes left no way, and the front desk decides to ask the person they protect after all. The case picks up where it stopped. */
export async function askAnyway(db: Db, clinicId: string, caseId: string) {
  return db.tx(async (t) => {
    const s = await getCase(t, caseId, true);
    if (s.clinic_id !== clinicId) throw new Error("case not found");
    if (s.status !== "failed" || !s.last_resort?.length) return { result: "closed" as const };
    if (s.latest <= addMin(new Date(), 30)) throw new Error("it is too late to ask anyone now");
    // They may have been booked some other way since: never a second visit for the same pain.
    if ((await t.q("select 1 from appointments where patient_id = $1 and status = 'booked' and lower(during) > now() and lower(during) < $2::timestamptz", [s.patient_id, s.latest.toISOString()])).length)
      throw new Error("this patient has a visit already");
    if (s.waitlist_id && (await t.q("select 1 from waitlist where id = $1 and status = 'booked'", [s.waitlist_id])).length) throw new Error("this patient has been booked already");
    if ((await t.q(`select 1 from cases where patient_id = $1 and status in ${LIVE}`, [s.patient_id])).length) throw new Error("this patient is already being helped");
    const ask = s.last_resort.filter((b) => !b.free);
    for (const b of ask) await t.q(
      "update appointments set note_read = jsonb_build_object('leave', false, 'because', $3::text, 'limits', coalesce(note_read->'limits', '[]'::jsonb), 'by', 'desk') where id = $1 and clinic_id = $2 and status = 'booked'", [b.id, clinicId, DESK_YES]);
    // a yes given before the search stopped does not count for what comes next
    await t.q("update cases set status = 'planning', last_resort = null, closed_at = null, consent = 'none', consent_at = null, consent_start = null, consent_dentist = null where id = $1", [s.id]);
    await say(t, s, "receptionist", "desk", `The front desk decides: ask ${ask.map((b) => b.name).join(" and ")} anyway`);
    await bump(t, s);
    return { result: "asking" as const };
  });
}

/** The dentist says no: nobody moves, everyone is told. */
export async function declineCase(db: Db, clinicId: string, caseId: string) {
  return db.tx(async (t) => {
    const s = await getCase(t, caseId, true);
    if (s.clinic_id !== clinicId) throw new Error("case not found");
    if (!["planning", "asking", "approval"].includes(s.status)) return { result: "closed" as const };
    await close(t, s, "cancelled");
    const p = await getPatient(t, s.patient_id);
    await send(t, await getClinic(t, clinicId), p, "urgent_no");
    await say(t, s, "receptionist", "declined", `The clinic stopped this plan. Nobody's booking changed; please call ${first(p.name)}`);
    return { result: "cancelled" as const };
  });
}

export { MAX_MOVES };
