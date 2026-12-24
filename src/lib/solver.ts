import { addMin, at, local as localSlow, toMin } from "./time";

/**
 * Making room on a full day: who could move where, so that one urgent patient fits?
 * Plain code, no model. It searches moves and chains of moves (A takes B's time, B takes a free one),
 * and `check` re-verifies any plan from scratch with separate logic, whoever proposed it.
 */

export type RoomDentist = { id: string; name: string; does: string[] | null }; // null = every treatment
export type Booking = {
  id: string; patientId: string; name: string; dentistId: string; code: string; proc: string;
  start: Date; end: Date; note: string; travelMin: number; fixed: string | null; // why it may not be moved, or null
  leave?: string | null; noteLimits?: Limit[]; unread?: boolean; // what the front desk's note means, read once and kept as facts
};
export type Limit = { days?: string[]; from?: string; to?: string }; // dates "YYYY-MM-DD" and clinic times "HH:MM"
export type Need = { patientId: string; code: string; minutes: number; dentistId: string | null; earliest: Date; latest: Date;
  limits?: Limit[]; windows?: { days: number[]; from: string; to: string }[]; // when they can come: every limit holds, any window will do
  notAt?: number[]; prefer?: { dentistId: string; start: Date } | null };      // times they turned down; the time they said yes to
export type World = {
  now: Date; tz: string; open: string; close: string; days: string[]; // clinic-local dates we may use
  dentists: RoomDentist[]; bookings: Booking[]; holds: { dentistId: string; start: Date; end: Date }[];
  kept?: { dentistId: string; start: Date; end: Date }[]; // free emergency slots: only an emergency visit may use them
};
export type Facts = { refused: string[]; limits: Record<string, Limit[]>; // keyed by booking id
  need?: Limit[]; notAt?: string[] };                                                     // what the urgent patient told us
export type Move = { bookingId: string; dentistId: string; start: Date; end: Date };
export type Plan = { urgent: { dentistId: string; start: Date; end: Date }; moves: Move[]; cost: number };

export const NO_FACTS = (): Facts => ({ refused: [], limits: {} });
const GRID = 15, MIN = 60_000;

const seen = new Map<string, ReturnType<typeof localSlow>>(); // the same few hundred grid times come up again and again
function local(d: Date, tz: string) {
  const k = `${tz}${d.getTime()}`;
  let v = seen.get(k);
  if (!v) { if (seen.size > 20_000) seen.clear(); seen.set(k, v = localSlow(d, tz)); }
  return v;
}
export const MAX_MOVES = 3;
/** Someone asked to move needs time to rearrange: nobody is offered a time less than this far away. */
export const NOTICE_MIN = 120;

const hit = (a: { start: Date; end: Date }, b: { start: Date; end: Date }) => a.start < b.end && b.start < a.end;
export const EMERGENCY = "emergency"; // a short visit to ease the pain; every dentist does it
const can = (d: RoomDentist, code: string) => code === EMERGENCY || d.does === null || d.does.includes(code);

function fits(limits: Limit[] | undefined, start: Date, end: Date, tz: string) {
  if (!limits?.length) return true;
  const s = local(start, tz), e = local(end, tz);
  // every limit a person has given must hold
  return limits.every((l) => (!l.days?.length || l.days.includes(s.date)) && (!l.from || toMin(s.hhmm) >= toMin(l.from)) && (!l.to || toMin(e.hhmm) <= toMin(l.to)));
}

const limitsOf = (b: Booking, f: Facts) => [...(f.limits[b.id] ?? []), ...(b.noteLimits ?? [])];

/** Can the urgent patient come then? Their words, their waitlist entry and what they already turned down all count. */
export function suits(n: Need, start: Date, end: Date, tz: string) {
  if (n.notAt?.includes(start.getTime()) || !fits(n.limits, start, end, tz)) return false;
  if (!n.windows?.length) return true;
  const s = local(start, tz), e = local(end, tz);
  return n.windows.some((w) => w.days.includes(s.isoDay) && toMin(w.from) <= toMin(s.hhmm) && toMin(e.hhmm) <= toMin(w.to));
}

type Slot = { dentistId: string; start: Date; end: Date };

function* grid(w: World, dentists: RoomDentist[], minutes: number, from: Date, to: Date): Generator<Slot> {
  for (const day of w.days) {
    const o = at(day, w.open, w.tz), c = at(day, w.close, w.tz);
    if (c <= from || o >= to) continue;
    for (let t = o; addMin(t, minutes) <= c; t = addMin(t, GRID)) {
      if (t < from || t >= to) continue;
      for (const d of dentists) yield { dentistId: d.id, start: t, end: addMin(t, minutes) };
    }
  }
}

/** What moving one person costs: asking at all, then how far their visit shifts. Lower is kinder. */
function moveCost(b: Booking, s: Slot, tz: string) {
  const a = local(b.start, tz), c = local(s.start, tz);
  const days = Math.abs(Math.round((at(c.date, "12:00", tz).getTime() - at(a.date, "12:00", tz).getTime()) / 86_400_000));
  return 10 + days * 3 + (Math.abs(toMin(a.hhmm) - toMin(c.hhmm)) / 60) * 0.5 + (s.dentistId === b.dentistId ? 0 : 2) + (s.start < b.start ? 0.5 : 0);
}

/**
 * The best few plans, one per set of people moved, cheapest first.
 * `agreed` holds moves people have already said yes to: reusing one is free, so a new plan keeps promises where it can.
 */
export function solve(w: World, need: Need, facts: Facts, o: { agreed?: Move[]; top?: number; maxMoves?: number } = {}): Plan[] {
  const top = o.top ?? 4, maxMoves = o.maxMoves ?? MAX_MOVES;
  const byId = new Map(w.bookings.map((b) => [b.id, b]));
  const agreed = new Map((o.agreed ?? []).map((m) => [m.bookingId, m]));
  const blocked = new Set(facts.refused);
  const movable = (b: Booking) => !b.fixed && !b.leave && !blocked.has(b.id);
  const best = new Map<string, Plan>();
  const closed = [...w.holds, ...(w.kept ?? [])];
  const worst = () => (best.size < top * 3 ? Infinity : Math.max(...[...best.values()].map((p) => p.cost)));

  // where each booking could go, cheapest first, computed once
  const cache = new Map<string, (Slot & { cost: number })[]>();
  const places = (b: Booking) => {
    let r = cache.get(b.id);
    if (!r) {
      const mins = (b.end.getTime() - b.start.getTime()) / MIN;
      r = [];
      for (const s of grid(w, w.dentists.filter((d) => can(d, b.code)), mins, addMin(w.now, Math.max(NOTICE_MIN, b.travelMin)), new Date(8.64e15))) {
        if (!fits(limitsOf(b, facts), s.start, s.end, w.tz)) continue;
        if (s.start.getTime() === b.start.getTime() && s.dentistId === b.dentistId) continue;
        const g = agreed.get(b.id);
        const same = g && g.dentistId === s.dentistId && g.start.getTime() === s.start.getTime();
        // someone who already told us what works is easier to ask again than a stranger
        r.push({ ...s, cost: same ? 0 : moveCost(b, s, w.tz) - (facts.limits[b.id]?.length ? 4 : 0) });
      }
      r.sort((x, y) => x.cost - y.cost || x.start.getTime() - y.start.getTime());
      cache.set(b.id, r);
    }
    return r;
  };

  const place = (urgent: Slot, queue: Booking[], moves: Move[], cost: number) => {
    if (cost >= worst()) return;
    if (!queue.length) {
      // letting down someone who already said yes has a price too
      for (const g of agreed.values()) if (!moves.some((m) => m.bookingId === g.bookingId && m.dentistId === g.dentistId && m.start.getTime() === g.start.getTime())) cost += 4;
      const key = moves.map((m) => m.bookingId).sort().join("|");
      const prev = best.get(key);
      if (!prev || prev.cost > cost + 0.01) best.set(key, { urgent, moves, cost: Math.round(cost * 100) / 100 });
      return;
    }
    const [b, ...rest] = queue;
    const gone = new Set([...moves.map((m) => m.bookingId), b.id, ...rest.map((x) => x.id)]);
    let free = 0, chained = 0;
    for (const s of places(b)) {
      if (cost + s.cost >= worst() || (free >= 4 && chained >= 6)) break;
      if (s.dentistId === urgent.dentistId && hit(s, urgent)) continue;
      if (moves.some((m) => hit(m, s) && (m.dentistId === s.dentistId || byId.get(m.bookingId)!.patientId === b.patientId))) continue;
      if (closed.some((h) => h.dentistId === s.dentistId && hit(h, s))) continue;
      const clash = w.bookings.filter((x) => !gone.has(x.id) && hit(x, s) && (x.dentistId === s.dentistId || x.patientId === b.patientId));
      if (clash.some((x) => !movable(x) || x.patientId === b.patientId)) continue;
      if (moves.length + 1 + rest.length + clash.length > maxMoves) continue;
      if (clash.length ? chained >= 6 : free >= 4) continue;
      if (clash.length) chained++; else free++;
      place(urgent, [...rest, ...clash], [...moves, { bookingId: b.id, dentistId: s.dentistId, start: s.start, end: s.end }], cost + s.cost);
    }
  };

  const who = w.dentists.filter((d) => can(d, need.code) && (!need.dentistId || need.dentistId === d.id));
  for (const u of grid(w, who, need.minutes, need.earliest, need.latest)) {
    if (u.end > need.latest || !suits(need, u.start, u.end, w.tz)) continue;
    if (closed.some((h) => h.dentistId === u.dentistId && hit(h, u))) continue;
    if (w.bookings.some((b) => b.patientId === need.patientId && hit(b, u))) continue;
    const clash = w.bookings.filter((b) => b.dentistId === u.dentistId && hit(b, u));
    if (clash.length > maxMoves || clash.some((b) => !movable(b))) continue;
    const wait = Math.max(0, (u.start.getTime() - need.earliest.getTime()) / 3_600_000);
    const kept = !need.prefer || (need.prefer.dentistId === u.dentistId && need.prefer.start.getTime() === u.start.getTime());
    place(u, clash, [], wait * 0.4 + (kept ? 0 : 6)); // they already said yes to a time: keep it if we can
  }
  return [...best.values()].sort((a, b) => a.cost - b.cost || a.urgent.start.getTime() - b.urgent.start.getTime()).slice(0, top);
}

/** Every rule a plan breaks, in plain words. Written separately from the search, so one can catch a mistake in the other. */
export function check(w: World, need: Need, facts: Facts, p: Plan): string[] {
  const bad: string[] = [];
  const den = new Map(w.dentists.map((d) => [d.id, d]));
  const after = new Map(w.bookings.map((b) => [b.id, { ...b }]));
  const label = (d: Date) => local(d, w.tz).hhmm;
  const inHours = (s: Date, e: Date) => {
    const a = local(s, w.tz), b = local(e, w.tz);
    return a.date === b.date && w.days.includes(a.date) && toMin(a.hhmm) >= toMin(w.open) && toMin(b.hhmm) <= toMin(w.close);
  };
  if (p.moves.length > MAX_MOVES) bad.push(`asks ${p.moves.length} people; the limit is ${MAX_MOVES}`);
  if (new Set(p.moves.map((m) => m.bookingId)).size !== p.moves.length) bad.push("moves the same booking twice");
  for (const m of p.moves) {
    const b = after.get(m.bookingId);
    if (!b) { bad.push("moves a booking that no longer exists"); continue; }
    if (b.fixed) bad.push(`${b.name} may not be moved: ${b.fixed}`);
    if (b.leave) bad.push(`${b.name} should be left alone: ${b.leave}`);
    if (facts.refused.includes(b.id)) bad.push(`${b.name} already said no`);
    if (m.end.getTime() - m.start.getTime() !== b.end.getTime() - b.start.getTime()) bad.push(`${b.name}'s treatment length changed`);
    if (!inHours(m.start, m.end)) bad.push(`${b.name} would be outside clinic hours at ${label(m.start)}`);
    if (m.start.getTime() < w.now.getTime() + Math.max(NOTICE_MIN, b.travelMin) * MIN) bad.push(`${b.name} would get too little notice`);
    if (!fits(limitsOf(b, facts), m.start, m.end, w.tz)) bad.push(`${b.name} said that time does not work`);
    const d = den.get(m.dentistId);
    if (!d || !can(d, b.code)) bad.push(`${d?.name ?? "that dentist"} does not do ${b.proc}`);
    Object.assign(b, { dentistId: m.dentistId, start: m.start, end: m.end });
  }
  const u = p.urgent, ud = den.get(u.dentistId);
  if (!ud || !can(ud, need.code)) bad.push("the urgent patient is with a dentist who does not do this treatment");
  if (need.dentistId && need.dentistId !== u.dentistId) bad.push("the urgent patient asked for a different dentist");
  if ((u.end.getTime() - u.start.getTime()) / MIN !== need.minutes) bad.push("the urgent visit has the wrong length");
  if (u.start < need.earliest) bad.push("the urgent patient could not get there in time");
  if (u.end > need.latest) bad.push("the urgent patient would be seen too late");
  if (!suits(need, u.start, u.end, w.tz)) bad.push("the urgent patient cannot come at that time");
  if (!inHours(u.start, u.end)) bad.push("the urgent visit is outside clinic hours");
  const all = [...after.values(), { id: "urgent", patientId: need.patientId, name: "the urgent patient", dentistId: u.dentistId, start: u.start, end: u.end }];
  const moved = new Set([...p.moves.map((m) => m.bookingId), "urgent"]);
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
    const a = all[i], b = all[j];
    if (!moved.has(a.id) && !moved.has(b.id)) continue;
    if (hit(a, b) && (a.dentistId === b.dentistId || a.patientId === b.patientId)) bad.push(`${a.name} and ${b.name} would overlap at ${label(a.start > b.start ? a.start : b.start)}`);
  }
  for (const x of all) if (moved.has(x.id) && w.holds.some((h) => h.dentistId === x.dentistId && hit(h, x))) bad.push(`${label(x.start)} is being offered to someone else`);
  for (const x of all) if (moved.has(x.id) && !(x.id === "urgent" && need.code === EMERGENCY) && w.kept?.some((h) => h.dentistId === x.dentistId && hit(h, x))) bad.push(`${label(x.start)} is kept for emergencies`);
  return bad;
}
