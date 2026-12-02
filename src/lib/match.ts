import { addMin, dayDiff, local, minutesBetween, toMin } from "./time";

/** A time window a patient can come: ISO weekdays (1 = Monday) and clinic-local times. */
export type Window = { days: number[]; from: string; to: string };

export type OpeningIn = { dentistId: string; start: Date; end: Date };

export type Candidate = {
  waitlistId: string;
  patientId: string;
  name: string;
  procedure: { code: string; name: string; minutes: number; priceInr: number };
  dentistId: string | null;
  windows: Window[];
  urgency: 1 | 2 | 3;
  createdAt: Date;
  currentStart: Date | null; // a later booking they want to move up from
  travelMin: number;
  visits: number;
  noShows: number;
  alreadyOffered: boolean;
  pendingOffer: boolean; // already holding another slot offer
  busy: { start: Date; end: Date }[]; // their other bookings
};

export type Ranked = { c: Candidate; start: Date; end: Date; score: number; reasons: string[] };
export type Rejected = { c: Candidate; why: string };

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

function fitsWindows(windows: Window[], start: Date, end: Date, tz: string) {
  if (windows.length === 0) return true;
  const s = local(start, tz), e = local(end, tz);
  if (s.date !== e.date) return false;
  return windows.some((w) => w.days.includes(s.isoDay) && toMin(w.from) <= toMin(s.hhmm) && toMin(e.hhmm) <= toMin(w.to));
}

const DAY = ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
export const describeWindows = (ws: Window[]) =>
  ws.length === 0 ? "any time" : ws.map((w) => `${[...w.days].sort((a, b) => a - b).map((d) => DAY[d]).join("/")} ${w.from}-${w.to}`).join("; ");

/**
 * Deterministic matcher: who may be offered this opening, and in what order.
 * Every rejection and every point of score carries a reason, so the clinic can see why.
 */
export function rank(o: OpeningIn, cands: Candidate[], now: Date, tz: string): { ranked: Ranked[]; rejected: Rejected[] } {
  const ranked: Ranked[] = [];
  const rejected: Rejected[] = [];
  const slotMin = minutesBetween(o.start, o.end);

  for (const c of cands) {
    const start = o.start;
    const end = addMin(start, c.procedure.minutes);
    const no = (why: string) => rejected.push({ c, why });

    if (c.alreadyOffered) { no("already offered this slot"); continue; }
    if (c.pendingOffer) { no("is deciding on another slot offer"); continue; }
    if (c.procedure.minutes > slotMin) { no(`${c.procedure.name} needs ${c.procedure.minutes} min; the slot is ${slotMin} min`); continue; }
    if (c.dentistId && c.dentistId !== o.dentistId) { no("waiting for a different dentist"); continue; }
    if (!fitsWindows(c.windows, start, end, tz)) { no(`can only come ${describeWindows(c.windows)}`); continue; }
    if (c.currentStart && c.currentStart.getTime() <= start.getTime()) { no("their own booking is already earlier"); continue; }
    if (minutesBetween(now, start) < c.travelMin) { no(`needs ${c.travelMin} min notice to reach the clinic`); continue; }
    if (c.busy.some((b) => b.start < end && start < b.end)) { no("has another booking at that time"); continue; }

    const reasons: string[] = [];
    let score = 0;
    const add = (pts: number, why: string) => { if (pts) { score += pts; reasons.push(`${pts > 0 ? "+" : ""}${pts} ${why}`); } };
    add(c.urgency === 3 ? 40 : c.urgency === 2 ? 20 : 0, c.urgency === 3 ? "urgent (pain)" : "soon");
    const waited = clamp(dayDiff(c.createdAt, now, tz), 0, 30);
    add(waited, `waiting ${waited} day${waited === 1 ? "" : "s"}`);
    if (c.currentStart) {
      const earlier = clamp(dayDiff(start, c.currentStart, tz), 0, 10);
      add(earlier * 2, `moves their visit ${earlier} day${earlier === 1 ? "" : "s"} earlier`);
    }
    add(Math.round((c.procedure.minutes / slotMin) * 10), "uses the slot fully");
    add(clamp(Math.round(c.procedure.priceInr / 250), 0, 30), `₹${c.procedure.priceInr} treatment`);
    add(-clamp(c.noShows * 20, 0, 60), `${c.noShows} past no-show${c.noShows === 1 ? "" : "s"}`);
    add(clamp(c.visits * 2, 0, 10), `${c.visits} past visit${c.visits === 1 ? "" : "s"}`);
    ranked.push({ c, start, end, score, reasons });
  }

  ranked.sort((a, b) => b.score - a.score || a.c.createdAt.getTime() - b.c.createdAt.getTime() || a.c.patientId.localeCompare(b.c.patientId));
  return { ranked, rejected };
}
