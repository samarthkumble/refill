import type { Db } from "./db";
import { must } from "./db";
import { mergeFacts, needRules, nextAction, readNeed, readReply, readReplyRules, type MoveReply } from "./planner";
import { enqueue } from "./queue";
import { check, MAX_MOVES, solve, type Booking, type Facts, type Limit, type Move, type Need, type Plan, type World } from "./solver";
import { addMin, at, fmtDay, fmtTime, local } from "./time";
import { dentistName, getClinic, getPatient, openSlot, proc, send, trace, when, type Clinic, type Patient } from "./workflow";

/**
 * Making room for someone in pain on a full day.
 *
 *   message -> case -> [planner picks a tool -> code runs it] -> questions to patients -> replies -> plan again if needed
 *   -> everyone agreed -> the dentist approves -> all bookings move in one transaction, or none do
 *
 * Events (a reply, a timeout, a freed slot) bump the case's version and queue a "think" job. A plan made on an older
 * version is thrown away, so two events at once can never act on stale facts.
 */

const HORIZON_DAYS = 5;      // how far ahead a moved visit may land
const MAX_ROUNDS = 6;        // plans per case before a person takes over
const MAX_ASKED = 8;         // people asked per case, ever
const STEPS = 5;             // tool calls per round
const ANSWER_MIN = 15;       // how long a patient gets to answer before their visit is left alone
const OPEN = "09:00", CLOSE = "20:00";
const NEVER_MOVE: Record<string, string> = { rct: "root canals are not moved", extraction: "extractions are not moved" };

type StoredPlan = { urgent: { dentistId: string; start: string; end: string }; moves: { bookingId: string; dentistId: string; start: string; end: string }[]; cost: number; by: "planner" | "rules" };
export type Case = {
  id: string; clinic_id: string; patient_id: string; waitlist_id: string | null; procedure_code: string; dentist_id: string | null;
  latest: Date; words: string; status: string; plan: StoredPlan | null; facts: Facts; version: number; rounds: number;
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
  const [dentists, rows, holds] = await Promise.all([
    db.q<{ id: string; name: string; does: string[] | null }>("select id, name, does from dentists where clinic_id = $1 order by name", [c.id]),
    db.q<{ id: string; patient_id: string; name: string; dentist_id: string; code: string; proc: string; start: Date; end: Date; note: string; travel_min: number; moved: boolean; elsewhere: boolean }>(
      `select a.id, a.patient_id, p.name, a.dentist_id, a.procedure_code as code, pr.name as proc, lower(a.during) as start, upper(a.during) as "end", a.note, p.travel_min,
              a.moved_at is not null as moved,
              exists (select 1 from asks k where k.appointment_id = a.id and k.status in ('sent', 'agreed') and k.case_id is distinct from $4::uuid) as elsewhere
       from appointments a join patients p on p.id = a.patient_id join procedures pr on pr.code = a.procedure_code
       where a.clinic_id = $1 and a.status = 'booked' and a.during && tstzrange($2::timestamptz, $3::timestamptz) order by lower(a.during), a.dentist_id`,
      [c.id, now.toISOString(), end.toISOString(), caseId]),
    db.q<{ dentist_id: string; start: Date; end: Date }>(
      `select k.dentist_id, lower(k.during) as start, upper(k.during) as "end" from asks k join cases s on s.id = k.case_id
       where s.clinic_id = $1 and k.status in ('sent', 'agreed') and k.case_id is distinct from $2::uuid`, [c.id, caseId]),
  ]);
  return {
    now, tz: c.tz, open: OPEN, close: CLOSE, days, dentists,
    bookings: rows.map((r): Booking => ({
      id: r.id, patientId: r.patient_id, name: r.name, dentistId: r.dentist_id, code: r.code, proc: r.proc, start: r.start, end: r.end, note: r.note, travelMin: r.travel_min,
      fixed: NEVER_MOVE[r.code] ?? (r.moved ? "already moved once for someone else" : r.elsewhere ? "is being asked for another patient"
        : r.start.getTime() < now.getTime() + (r.travel_min + 60) * 60_000 ? "starts too soon to change" : null),
    })),
    holds: holds.map((h) => ({ dentistId: h.dentist_id, start: h.start, end: h.end })),
  };
}

async function needOf(db: Db, s: Case, now: Date): Promise<Need> {
  const pr = await proc(db, s.procedure_code), p = await getPatient(db, s.patient_id);
  return { patientId: s.patient_id, code: pr.code, minutes: pr.minutes, dentistId: s.dentist_id, earliest: addMin(now, Math.max(30, p.travel_min)), latest: s.latest };
}

// ---------------------------------------------------------------- starting and waking a case

/** Opens a case for a patient who needs to be seen by the end of the next clinic day. One live case per patient. */
export async function startCase(db: Db, clinicId: string, patientId: string, words: string): Promise<string | null> {
  return db.tx(async (t) => {
    const c = await getClinic(t, clinicId), p = await getPatient(t, patientId);
    const [w] = await t.q<{ id: string; procedure_code: string; dentist_id: string | null }>(
      "select id, procedure_code, dentist_id from waitlist where patient_id = $1 and status = 'active' order by urgency desc, created_at limit 1", [patientId]);
    const now = new Date();
    const tomorrow = local(addMin(at(local(now, c.tz).date, "12:00", c.tz), 1440), c.tz).date;
    const rows = await t.q<{ id: string }>(
      `insert into cases (clinic_id, patient_id, waitlist_id, procedure_code, dentist_id, latest, words) values ($1, $2, $3, $4, $5, $6, $7)
       on conflict (patient_id) where (status in ${LIVE}) do nothing returning id`,
      [clinicId, patientId, w?.id ?? null, w?.procedure_code ?? "consult", w?.dentist_id ?? null, at(tomorrow, CLOSE, c.tz).toISOString(), words.slice(0, 600)]);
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
export async function wakeCases(t: Db, clinicId: string, why: string): Promise<boolean> {
  const rows = await t.q<Case>("select * from cases where clinic_id = $1 and status in ('planning', 'asking') order by id for update", [clinicId]);
  for (const s of rows) { await bump(t, s); await say(t, s, "supervisor", "wake", `Planning again: ${why}`); }
  return rows.length > 0;
}

/** A message that is not a plain answer: is it pain, danger, or someone running late? Returns true if handled here. */
export async function helpInPain(db: Db, c: Clinic, p: Patient, text: string, bookingStart: Date | null): Promise<boolean> {
  const r = await readNeed(db, text, c.chaos_llm_fail_rate);
  const n = r.ok ? r.value : needRules(text);
  const src = r.ok ? "model" : "rules";
  const base = { clinic_id: c.id, id: "" };
  if (n.danger !== "none") {
    await send(db, c, p, "emergency");
    await say(db, base, "supervisor", "emergency", `Front desk, call ${first(p.name)} now: ${n.danger.replace("_", " ")} (${n.gloss}). Told to go to hospital; no booking made`, { source: src }, r.ms);
    return true;
  }
  if (n.late_minutes && n.late_minutes > 0) {
    await send(db, c, p, "handoff");
    await say(db, base, "supervisor", "handoff", `Front desk: ${first(p.name)} will be about ${Math.round(n.late_minutes)} min late`, { source: src }, r.ms);
    return true;
  }
  if (!n.pain) return false;
  await say(db, base, "triage", "pain", `${first(p.name)}: "${text.slice(0, 60)}" → in pain (${src})`, { gloss: n.gloss, source: src }, r.ms);
  if (bookingStart && bookingStart.getTime() - Date.now() < 36 * 3_600_000) return false; // already seen soon: a person decides
  const id = await startCase(db, c.id, p.id, text);
  if (!id) await send(db, c, p, "handoff");
  return true;
}

// ---------------------------------------------------------------- the planner loop

const moveKey = (m: { bookingId: string; dentistId: string; start: Date | string }) => `${m.bookingId}|${m.dentistId}|${new Date(m.start).toISOString()}`;

export async function think(db: Db, caseId: string) {
  const s = await getCase(db, caseId);
  if (s.status !== "planning" && s.status !== "asking") return;
  const c = await getClinic(db, s.clinic_id), p = await getPatient(db, s.patient_id);
  const now = new Date();
  const asks = await asksOf(db, s.id);
  if (s.latest <= addMin(now, 30)) return giveUp(db, s, "the time ran out");
  if (s.rounds >= MAX_ROUNDS || new Set(asks.map((a) => a.patient_id)).size >= MAX_ASKED) return giveUp(db, s, "enough people have been asked");

  const w = await loadWorld(db, c, s.id, now), need = await needOf(db, s, now), pr = await proc(db, s.procedure_code);
  const dn = new Map(w.dentists.map((d) => [d.id, d.name]));
  const byId = new Map(w.bookings.map((b) => [b.id, b]));
  const key = new Map(w.bookings.map((b, i) => [b.id, `B${i + 1}`]));
  const byKey = new Map([...key].map(([id, k]) => [k, id]));
  const agreed: Move[] = asks.filter((a) => a.status === "agreed").map((a) => ({ bookingId: a.appointment_id, dentistId: a.dentist_id, start: a.start, end: a.end }));
  const t = (d: Date) => `${fmtDay(d, c.tz)} ${fmtTime(d, c.tz)}`;
  const lim = (l: Limit) => [l.days?.length ? `only on ${l.days.join(", ")}` : "", l.from ? `from ${l.from}` : "", l.to ? `done by ${l.to}` : ""].filter(Boolean).join(" ");

  // Nothing left that respects the notes. A person may still decide to ask someone we left alone, so say who that would be.
  const lastResort = (f: Facts) => {
    const [x] = solve(w, need, { ...f, avoid: [] }, { agreed, top: 1 });
    return x ? `the only way left would mean asking ${x.moves.filter((m) => f.avoid.includes(m.bookingId)).map((m) => { const b = byId.get(m.bookingId)!; return `${first(b.name)} (${b.note})`; }).join(" and ")}, which is your decision` : "no way to make room without breaking someone's limits";
  };

  let facts = s.facts, plans: Plan[] = [], chosen: Plan | null = null, by: "planner" | "rules" = "planner", why = "";
  const log: string[] = [];
  const describe = (x: Plan, i: number) => `P${i + 1}: ${first(p.name)} at ${t(x.urgent.start)} with ${dn.get(x.urgent.dentistId)}. ${x.moves.length ? `Ask ${x.moves.length}: ` : "Nobody has to move."}` +
    x.moves.map((m) => { const b = byId.get(m.bookingId)!; return `${key.get(b.id)} ${first(b.name)} (${b.proc}${b.note ? `; note: ${b.note}` : ""}) from ${t(b.start)} to ${t(m.start)} with ${dn.get(m.dentistId)}${agreed.some((a) => moveKey(a) === moveKey(m)) ? " [already agreed]" : ""}`; }).join("; ");

  const soon = w.bookings.filter((b) => b.start < s.latest && b.end > need.earliest);
  const view = {
    need: `${first(p.name)}: ${pr.name}, ${pr.minutes} minutes, between ${t(need.earliest)} and ${t(s.latest)}. Dentists who do this: ${w.dentists.filter((d) => !d.does || d.does.includes(pr.code)).map((d) => d.name).join(", ")}. Their words: """${s.words}"""`,
    bookings: `Dates we can use: ${w.days.map((d) => `${d} (${fmtDay(at(d, "12:00", c.tz), c.tz)})`).join(", ")}\n` + soon.map((b) =>
      `${key.get(b.id)} | ${dn.get(b.dentistId)} | ${t(b.start)}-${fmtTime(b.end, c.tz)} | ${first(b.name)} | ${b.proc} | ${b.fixed ? `CANNOT MOVE: ${b.fixed}` : "can be asked"}${b.note ? ` | note: ${b.note}` : ""}`).join("\n"),
    facts: "", log,
  };

  for (let step = 0; step < STEPS && !chosen; step++) {
    view.facts = [
      ...facts.refused.filter((id) => byId.has(id)).map((id) => `${key.get(id)} ${first(byId.get(id)!.name)}: said no or did not answer. Will not be asked again.`),
      ...Object.entries(facts.limits).filter(([id]) => byId.has(id)).map(([id, ls]) => `${key.get(id)} ${first(byId.get(id)!.name)}: ${ls.map(lim).join(" and ")}.`),
      ...facts.avoid.filter((id) => byId.has(id)).map((id) => `${key.get(id)} ${first(byId.get(id)!.name)}: you decided not to ask them.`),
      ...agreed.filter((a) => byId.has(a.bookingId)).map((a) => `${key.get(a.bookingId)} ${first(byId.get(a.bookingId)!.name)}: agreed to ${t(a.start)}.`),
    ].join("\n") || "nothing yet";
    const r = await nextAction(db, view, c.chaos_llm_fail_rate);
    if (!r.ok) {
      // Without the model nobody has read the notes, so anyone with a note is left alone.
      by = "rules";
      facts = { ...facts, avoid: [...new Set([...facts.avoid, ...w.bookings.filter((b) => b.note).map((b) => b.id)])] };
      plans = solve(w, need, facts, { agreed });
      chosen = plans[0] ?? null;
      why = "the AI is unavailable, so only people without a note may be asked";
      await say(db, s, "planner", "tool", `AI unavailable (${r.error}): planning by rules, leaving out everyone with a note`, { tool: "rules", source: "rules" }, r.ms);
      break;
    }
    const a = r.value;
    if (a.tool === "find_plans") {
      // people code already protects (fixed treatments, a no) do not need the planner's opinion
      a.avoid = a.avoid.filter((x) => { const b = byId.get(byKey.get(x.booking.trim().toUpperCase()) ?? ""); return !b || (!b.fixed && !facts.refused.includes(b.id)); });
      const m = mergeFacts(facts, a, byKey, w.days);
      facts = m.facts;
      const t0 = Date.now();
      plans = solve(w, need, facts, { agreed });
      const named = a.avoid.flatMap((x) => { const b = byId.get(byKey.get(x.booking.trim().toUpperCase()) ?? ""); return b ? [`${first(b.name)} (${x.because})`] : []; });
      log.push(`find_plans → ${plans.length ? `\n${plans.map(describe).join("\n")}` : "no legal plan"}${m.dropped.length ? `\nunknown bookings ignored: ${m.dropped.join(", ")}` : ""}`);
      await say(db, s, "planner", "tool", `Searched for room: ${plans.length ? `${plans.length} way${plans.length > 1 ? "s" : ""} found, the best asks ${plans[0].moves.length}` : "no way found"}${named.length ? `. Leaves out ${named.join(", ")}` : ""}`,
        { tool: "find_plans", source: "model", why: a.why, leftAlone: named, plans: plans.map(describe), solverMs: Date.now() - t0 }, r.ms);
    } else if (a.tool === "ask_patients") {
      const i = Number(/^P(\d+)$/i.exec(a.plan?.trim() ?? "")?.[1] ?? 0) - 1;
      if (!plans[i]) { log.push(`ask_patients ${a.plan ?? ""} → refused: ${plans.length ? "there is no such plan" : "call find_plans first"}`); continue; }
      const bad = check(w, need, facts, plans[i]);
      if (bad.length) { log.push(`ask_patients P${i + 1} → refused by the rules: ${bad.join("; ")}`); await say(db, s, "guard", "refused", `Plan refused: ${bad.join("; ")}`); continue; }
      chosen = plans[i]; why = a.why;
    } else {
      // Passing the patient on is the easy way out: not allowed while a legal plan exists.
      if (!plans.length) plans = solve(w, need, facts, { agreed });
      if (plans.length) { log.push(`give_to_front_desk → refused: a legal plan exists\n${plans.map(describe).join("\n")}`); await say(db, s, "guard", "refused", "Not handed over: there is still a way to make room"); continue; }
      return giveUp(db, s, lastResort(facts), facts);
    }
  }
  if (!chosen) {
    if (!plans.length) plans = solve(w, need, facts, { agreed });
    if (!plans.length) return giveUp(db, s, lastResort(facts), facts);
    chosen = plans[0]; why ||= "cheapest legal plan";
  }
  if (check(w, need, facts, chosen).length) return giveUp(db, s, "the plan broke a rule", facts);
  await applyPlan(db, s, c, p, chosen, facts, by, why);
}

/** Sends the plan's questions, keeps answers that still count, and releases people who are no longer needed. */
async function applyPlan(db: Db, s: Case, c: Clinic, p: Patient, plan: Plan, facts: Facts, by: "planner" | "rules", why: string) {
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
      const [b] = await t.q<{ patient_id: string; code: string; start: Date; end: Date }>(
        `select patient_id, procedure_code as code, lower(during) as start, upper(during) as "end" from appointments where id = $1 and status = 'booked'`, [m.bookingId]);
      if (!b) throw new Error("booking not found while asking"); // retried by the queue with fresh facts
      const q = await getPatient(t, b.patient_id), pr = await proc(t, b.code), o = when(c, b.start, q.lang);
      const exp = addMin(new Date(), ANSWER_MIN);
      const [k] = await t.q<{ id: string }>(
        `insert into asks (case_id, appointment_id, patient_id, dentist_id, was, during, expires_at)
         values ($1, $2, $3, $4, tstzrange($5::timestamptz, $6::timestamptz, '[)'), tstzrange($7::timestamptz, $8::timestamptz, '[)'), $9) returning id`,
        [s.id, m.bookingId, q.id, m.dentistId, b.start.toISOString(), b.end.toISOString(), m.start.toISOString(), m.end.toISOString(), exp.toISOString()]);
      await send(t, c, q, "move_ask", { proc: pr.name, dentist: await dentistName(t, m.dentistId), ...when(c, m.start, q.lang), oldDay: o.day, oldTime: o.time });
      await enqueue(t, { clinicId: c.id, kind: "ask_timeout", payload: { askId: k.id }, runAt: exp, dedupeKey: `ask:${k.id}` });
      if (c.demo) await t.q("update patients set playable = true where id = $1", [q.id]); // the visitor plays whoever is asked
      names.push(`${first(q.name)} (${fmtDay(b.start, c.tz)} ${fmtTime(b.start, c.tz)} → ${fmtDay(m.start, c.tz)} ${fmtTime(m.start, c.tz)})`);
    }
    const waiting = names.length + live.filter((a) => a.status === "sent" && keep.has(moveKey({ bookingId: a.appointment_id, dentistId: a.dentist_id, start: a.start }))).length;
    const stored: StoredPlan = { urgent: { dentistId: plan.urgent.dentistId, start: plan.urgent.start.toISOString(), end: plan.urgent.end.toISOString() },
      moves: plan.moves.map((m) => ({ bookingId: m.bookingId, dentistId: m.dentistId, start: m.start.toISOString(), end: m.end.toISOString() })), cost: plan.cost, by };
    await t.q("update cases set status = $2, plan = $3, facts = $4, rounds = rounds + 1 where id = $1", [s.id, waiting ? "asking" : "approval", JSON.stringify(stored), JSON.stringify(facts)]);
    if (cur.rounds === 0) await send(t, c, p, names.length ? "urgent_wait" : "handoff");
    if (names.length) await say(t, s, "planner", "asked", `Plan ${cur.rounds + 1}: ${first(p.name)} at ${fmtTime(plan.urgent.start, c.tz)}. Asking ${names.join(", ")}`, { why, by });
    if (!waiting) await readyForDentist(t, s, c, p, plan);
  });
}

async function readyForDentist(t: Db, s: Case, c: Clinic, p: Patient, plan: Plan) {
  await say(t, s, "supervisor", "approval", `${plan.moves.length ? `Everyone agreed. ` : ""}Waiting for the dentist to approve: ${first(p.name)} at ${fmtDay(plan.urgent.start, c.tz)} ${fmtTime(plan.urgent.start, c.tz)}`);
}

async function giveUp(db: Db, s: Case, why: string, facts?: Facts) {
  await db.tx(async (t) => {
    const cur = await getCase(t, s.id, true);
    if (cur.version !== s.version || !["planning", "asking"].includes(cur.status)) return;
    await close(t, cur, "failed", facts);
    const c = await getClinic(t, s.clinic_id), p = await getPatient(t, s.patient_id);
    await send(t, c, p, "urgent_no");
    await say(t, s, "supervisor", "failed", `Front desk, please call ${first(p.name)}: ${why}. Nobody's booking changed`);
  });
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
}

// ---------------------------------------------------------------- replies from the people we asked

/** The question a message may be answering: the latest one sent before the message arrived. */
export async function askFor(db: Db, patientId: string, before: Date): Promise<Ask | null> {
  const [a] = await db.q<Ask>(`${ASK} where patient_id = $1 and sent_at <= $2::timestamptz and sent_at > $2::timestamptz - interval '1 day' and status <> 'withdrawn' order by sent_at desc limit 1`, [patientId, before.toISOString()]);
  return a && ["sent", "agreed", "conditional", "expired"].includes(a.status) ? a : null;
}

/** Returns false when the message is not about our question, so the normal triage reads it. */
export async function handleAskReply(db: Db, c: Clinic, p: Patient, ask: Ask, text: string): Promise<boolean> {
  const now = new Date();
  const days = Array.from({ length: HORIZON_DAYS + 1 }, (_, i) => addMin(at(local(now, c.tz).date, "12:00", c.tz), i * 1440)).map((d) => `${local(d, c.tz).date} = ${fmtDay(d, c.tz)}`).join(", ");
  const t = (d: Date) => `${fmtDay(d, c.tz)} at ${fmtTime(d, c.tz)}`;
  const r = await readReply(db, { text, asked: t(ask.start), current: t(ask.was_start), today: fmtDay(now, c.tz), days }, c.chaos_llm_fail_rate);
  const v: MoveReply = r.ok ? r.value : readReplyRules(text);
  const sure = v.confidence >= 0.6;
  if (v.answer === "cancel" && sure) return false; // they are cancelling the visit itself: the normal flow does that, and frees the time
  const lim: Limit = { days: v.days.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)), from: v.from ?? undefined, to: v.to ?? undefined };
  const hasLimit = !!(lim.days!.length || lim.from || lim.to);

  return db.tx(async (x) => {
    const s = await getCase(x, ask.case_id, true);
    const [a] = await x.q<Ask>(`${ASK} where id = $1`, [ask.id]);
    if (!["planning", "asking", "approval"].includes(s.status)) return false;
    const o = when(c, a.was_start, p.lang), old = { oldDay: o.day, oldTime: o.time }, n = when(c, a.start, p.lang);
    const note = (kind: string, sum: string) => say(x, s, "triage", kind, `${first(p.name)}: "${text.slice(0, 60)}" → ${sum} (${r.ok ? "model" : "rules fallback"}, ${Math.round(v.confidence * 100)}%)`, { ...v, source: r.ok ? "model" : "rules" }, r.ms);
    const respond = (status: string) => x.q("update asks set status = $2, responded_at = now() where id = $1", [a.id, status]);

    if (v.answer === "yes" && sure && !hasLimit && !v.unmet) {
      if (a.status === "agreed") { await note("reply", "agrees (again)"); return true; }
      if (a.status !== "sent") { await note("reply", "agrees, but we are no longer asking"); await send(x, c, p, "move_keep", o); return true; }
      await respond("agreed");
      await note("reply", `agrees to ${t(a.start)}`);
      await send(x, c, p, "move_wait", old);
      const open = (await asksOf(x, s.id)).filter((k) => k.status === "sent").length;
      if (!open && s.status === "asking" && s.plan) {
        await x.q("update cases set status = 'approval' where id = $1", [s.id]);
        await readyForDentist(x, s, c, await getPatient(x, s.patient_id), toPlan(s.plan));
      }
      return true;
    }
    if (v.answer === "question" || v.answer === "other" || !sure) {
      if (v.answer === "question" && a.status === "sent") { await note("reply", "asks why; the choice is theirs"); await send(x, c, p, "move_why", { ...old, ...n }); return true; }
      if (a.status !== "sent") return false; // not about our question any more
      await note("reply", "unclear, still waiting"); await send(x, c, p, "move_why", { ...old, ...n });
      return true;
    }
    // a no, a condition, or a change of mind after a yes
    const facts: Facts = { refused: [...s.facts.refused], avoid: s.facts.avoid, limits: { ...s.facts.limits } };
    const cond = (v.answer === "conditional" || hasLimit) && hasLimit && !v.unmet;
    if (cond) facts.limits[a.appointment_id] = [...(facts.limits[a.appointment_id] ?? []), lim];
    else if (!facts.refused.includes(a.appointment_id)) facts.refused.push(a.appointment_id);
    await respond(cond ? "conditional" : "declined");
    const words = [lim.days!.length ? `on ${lim.days!.join(", ")}` : "", lim.from ? `from ${lim.from}` : "", lim.to ? `done by ${lim.to}` : ""].filter(Boolean).join(", ");
    await note("reply", cond ? `can move, but only ${words}` : v.unmet ? `wants something we cannot promise: ${v.gloss}` : "says no");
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
    if (a.status !== "sent" || s.status !== "asking") return;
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
      if (bad.length) throw new Stale(bad.join("; "));

      // Step everyone out, then in: moving them one by one could make two people overlap for a moment.
      if (ids.length) await t.q("update appointments set status = 'cancelled' where id = any($1::uuid[])", [ids]);
      for (const m of plan.moves) await t.q(
        "update appointments set status = 'booked', dentist_id = $2, during = tstzrange($3::timestamptz, $4::timestamptz, '[)'), moved_at = now() where id = $1",
        [m.bookingId, m.dentistId, m.start.toISOString(), m.end.toISOString()]);
      await t.q(
        `insert into appointments (clinic_id, dentist_id, patient_id, procedure_code, during, source, note)
         values ($1, $2, $3, $4, tstzrange($5::timestamptz, $6::timestamptz, '[)'), 'refill', 'Urgent: room was made for this visit')`,
        [clinicId, plan.urgent.dentistId, p.id, s.procedure_code, plan.urgent.start.toISOString(), plan.urgent.end.toISOString()]);
      for (const a of yes) {
        const q = await getPatient(t, a.patient_id), b = w.bookings.find((x) => x.id === a.appointment_id)!;
        await t.q("update asks set status = 'moved' where id = $1", [a.id]);
        await send(t, c, q, "move_done", { proc: b.proc, dentist: await dentistName(t, a.dentist_id), ...when(c, a.start, q.lang) });
      }
      await send(t, c, p, "urgent_booked", { proc: pr.name, dentist: await dentistName(t, plan.urgent.dentistId), ...when(c, plan.urgent.start, p.lang) });
      await t.q("update cases set status = 'done', closed_at = now(), version = version + 1 where id = $1", [s.id]);
      if (s.waitlist_id) {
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
