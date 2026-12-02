/**
 * npm run eval:sim — a 30-day, two-dentist clinic simulated 20 times. Compares three ways of handling a freed slot:
 *   none          the slot stays empty (what usually happens)
 *   receptionist  the front desk phones the waitlist one by one, in the same ranked order, when free
 *   refill        Refill's waves of WhatsApp offers with a hold, first yes wins
 * Every policy sees the same days, cancellations, patients and yes/no decisions (common random numbers),
 * and uses the real matcher from src/lib/match.ts. All behaviour parameters are assumptions, listed in ASSUME.
 */
import { writeFileSync } from "node:fs";
import { rank, type Candidate, type Window } from "../src/lib/match";

const ASSUME = {
  days: 30, seeds: 20, dentists: 2, open: 9 * 60, close: 20 * 60,
  utilisation: 0.78,                 // share of chair time booked
  cancelRate: 0.12,                  // bookings cancelled ahead of time
  cancelLeadHours: [2, 48],          // how long before the visit a cancellation arrives (uniform)
  noShowRate: 0.06,                  // patients who just don't come (found 10 min after start)
  waitlistStart: 12, waitlistPerDay: 2.5, waitlistMaxDays: 21,
  replyRate: 0.85,                   // patients who answer a WhatsApp offer at all
  replyMedianMin: 9,                 // median time to answer while awake (log-normal, sigma 1)
  acceptRate: 0.55,                  // chance a patient takes a slot that fits their stated availability
  pickupRate: 0.5,                   // chance a patient answers the receptionist's call
  callMin: 3,                        // minutes per call, answered or not
  deskDelayMeanMin: 30,              // receptionist is busy with walk-ins before starting the calls (exponential)
  deskMaxCalls: 8,
  waveSize: 3, holdMin: 10, maxWaves: 3,
  quietFrom: 21 * 60, quietTo: 8 * 60, sleepFrom: 22 * 60, wakeAt: 7 * 60,
};

const PROCS = [
  { code: "consult", name: "Consultation", minutes: 15, priceInr: 400, w: 0.15 },
  { code: "cleaning", name: "Cleaning", minutes: 30, priceInr: 1200, w: 0.35 },
  { code: "extraction", name: "Extraction", minutes: 30, priceInr: 1500, w: 0.1 },
  { code: "filling", name: "Filling", minutes: 45, priceInr: 1800, w: 0.2 },
  { code: "crown_fit", name: "Crown fitting", minutes: 45, priceInr: 2500, w: 0.1 },
  { code: "rct", name: "Root canal", minutes: 60, priceInr: 6500, w: 0.1 },
];

// ---------------------------------------------------------------- deterministic randomness

function mulberry(seed: number) {
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const hash = (...xs: (string | number)[]) => { let h = 2166136261; for (const c of xs.join("|")) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
/** A fixed draw per (purpose, ids): the same patient makes the same decision about the same slot under every policy. */
const draw = (...xs: (string | number)[]) => mulberry(hash(...xs))();
const pick = <T extends { w: number }>(r: number, xs: T[]) => { let a = 0; for (const x of xs) { a += x.w; if (r < a) return x; } return xs[xs.length - 1]; };
const logNormal = (u1: number, u2: number, median: number) => median * Math.exp(Math.sqrt(-2 * Math.log(u1 || 1e-9)) * Math.cos(2 * Math.PI * u2));

// ---------------------------------------------------------------- world

const BASE = Date.UTC(2026, 11, 7); // a Monday; the sim runs in UTC minutes
const D = (min: number) => new Date(BASE + min * 60_000);
const tod = (min: number) => ((min % 1440) + 1440) % 1440;
const dayOf = (min: number) => Math.floor(min / 1440);

type Appt = { id: string; dentist: string; start: number; end: number; proc: (typeof PROCS)[number] };
type Wait = { id: string; arrives: number; proc: (typeof PROCS)[number]; windows: Window[]; urgency: 1 | 2 | 3; travel: number; noShows: number };
type Opening = { id: string; dentist: string; start: number; end: number; at: number; kind: "cancel" | "no_show" };

function world(seed: number) {
  const r = mulberry(seed * 7919 + 1);
  const appts: Appt[] = [];
  for (let d = 0; d < ASSUME.days; d++) for (let k = 0; k < ASSUME.dentists; k++) {
    let t = d * 1440 + ASSUME.open;
    while (true) {
      const proc = pick(r(), PROCS.map((p) => p));
      if (tod(t) + proc.minutes > ASSUME.close) break;
      if (r() < ASSUME.utilisation) appts.push({ id: `a${appts.length}`, dentist: `d${k}`, start: t, end: t + proc.minutes, proc });
      t += proc.minutes;
    }
  }
  const waits: Wait[] = [];
  const addWait = (arrives: number) => {
    const u = r();
    const windows: Window[] = u < 0.4 ? [] : u < 0.7 ? [{ days: [1, 2, 3, 4, 5], from: "16:00", to: "20:00" }]
      : u < 0.9 ? [{ days: [1, 2, 3, 4, 5, 6, 7], from: "09:00", to: "13:00" }] : [{ days: [6, 7], from: "09:00", to: "20:00" }];
    const uu = r();
    waits.push({ id: `w${waits.length}`, arrives, proc: pick(r(), PROCS), windows, urgency: uu < 0.6 ? 1 : uu < 0.9 ? 2 : 3, travel: 15 + Math.floor(r() * 46), noShows: r() < 0.15 ? 1 : 0 });
  };
  for (let i = 0; i < ASSUME.waitlistStart; i++) addWait(-Math.floor(r() * 14) * 1440);
  for (let d = 0; d < ASSUME.days; d++) { const L = Math.exp(-ASSUME.waitlistPerDay); let n = 0, p = 1; do { n++; p *= r(); } while (p > L); for (let i = 0; i < n - 1; i++) addWait(d * 1440 + Math.floor(r() * 1440)); }

  const openings: Opening[] = [];
  for (const a of appts) {
    if (draw(seed, "cancel", a.id) < ASSUME.cancelRate) {
      const [lo, hi] = ASSUME.cancelLeadHours;
      const lead = (lo + draw(seed, "lead", a.id) * (hi - lo)) * 60;
      openings.push({ id: `o${a.id}`, dentist: a.dentist, start: a.start, end: a.end, at: Math.max(0, a.start - lead), kind: "cancel" });
    } else if (draw(seed, "noshow", a.id) < ASSUME.noShowRate) {
      openings.push({ id: `o${a.id}`, dentist: a.dentist, start: a.start + 10, end: a.end, at: a.start + 10, kind: "no_show" });
    }
  }
  openings.sort((a, b) => a.at - b.at);
  return { appts, waits, openings };
}

// ---------------------------------------------------------------- policies

type Result = { openings: number; filled: number; freedMin: number; refilledMin: number; inr: number; fillMins: number[]; messages: number; deskMin: number };
const empty = (): Result => ({ openings: 0, filled: 0, freedMin: 0, refilledMin: 0, inr: 0, fillMins: [], messages: 0, deskMin: 0 });

function candidates(w: ReturnType<typeof world>, booked: Set<string>, busyUntil: Map<string, number>, now: number): Candidate[] {
  return w.waits.filter((x) => x.arrives <= now && now - x.arrives < ASSUME.waitlistMaxDays * 1440 && !booked.has(x.id) && (busyUntil.get(x.id) ?? -1) <= now)
    .map((x) => ({
      waitlistId: x.id, patientId: x.id, name: x.id, procedure: x.proc, dentistId: null, windows: x.windows, urgency: x.urgency,
      createdAt: D(x.arrives), currentStart: null, travelMin: x.travel, visits: 0, noShows: x.noShows, alreadyOffered: false, pendingOffer: false, busy: [],
    }));
}

const awake = (t: number) => tod(t) >= ASSUME.wakeAt && tod(t) < ASSUME.sleepFrom;
const nextWake = (t: number) => (awake(t) ? t : tod(t) >= ASSUME.sleepFrom ? dayOf(t) * 1440 + 1440 + ASSUME.wakeAt : dayOf(t) * 1440 + ASSUME.wakeAt);
const quiet = (t: number) => tod(t) >= ASSUME.quietFrom || tod(t) < ASSUME.quietTo;
const afterQuiet = (t: number) => (!quiet(t) ? t : tod(t) >= ASSUME.quietFrom ? dayOf(t) * 1440 + 1440 + ASSUME.quietTo : dayOf(t) * 1440 + ASSUME.quietTo);

function book(res: Result, o: Opening, c: Candidate, when: number, booked: Set<string>) {
  booked.add(c.patientId);
  res.filled++; res.refilledMin += c.procedure.minutes; res.inr += c.procedure.priceInr; res.fillMins.push(when - o.at);
}

function runRefill(w: ReturnType<typeof world>, seed: number): Result {
  const res = empty(), booked = new Set<string>(), busy = new Map<string, number>();
  for (const o of w.openings) {
    res.openings++; res.freedMin += o.end - o.start;
    let t = afterQuiet(o.at);
    // Offers stay open until the patient could no longer make it; the first yes from any wave wins.
    const open: { c: Candidate; at: number; yes: boolean }[] = [];
    let winner: { c: Candidate; at: number } | null = null;
    for (let wave = 1; wave <= ASSUME.maxWaves && !winner; wave++) {
      if (t > o.start - 15) break;
      const offeredIds = new Set(open.map((x) => x.c.patientId));
      const { ranked } = rank({ dentistId: o.dentist, start: D(o.start), end: D(o.end) },
        candidates(w, booked, busy, t).filter((c) => !offeredIds.has(c.patientId)), D(t), "UTC");
      const offered = ranked.slice(0, ASSUME.waveSize);
      if (!offered.length) break;
      res.messages += offered.length;
      for (const r of offered) {
        busy.set(r.c.patientId, o.start);
        if (draw(seed, "replies", r.c.patientId, o.id) >= ASSUME.replyRate) { open.push({ c: r.c, at: Infinity, yes: false }); continue; }
        const at = nextWake(t) + logNormal(draw(seed, "d1", r.c.patientId, o.id), draw(seed, "d2", r.c.patientId, o.id), ASSUME.replyMedianMin);
        res.messages++; // their reply
        open.push({ c: r.c, at, yes: draw(seed, "accept", r.c.patientId, o.id) < ASSUME.acceptRate && at < o.start - r.c.travelMin });
      }
      const next = t + ASSUME.holdMin;
      const firstYes = open.filter((x) => x.yes).sort((a, b) => a.at - b.at)[0];
      if (firstYes && (firstYes.at <= next || wave === ASSUME.maxWaves)) winner = { c: firstYes.c, at: firstYes.at };
      else {
        const allNo = open.every((x) => !x.yes && x.at < next);
        t = allNo ? Math.max(t, ...open.map((x) => x.at)) : next;
      }
    }
    if (!winner) {
      const late = open.filter((x) => x.yes).sort((a, b) => a.at - b.at)[0];
      if (late) winner = { c: late.c, at: late.at };
    }
    if (winner) { book(res, o, winner.c, winner.at, booked); res.messages += open.length; } // confirmation and "taken" notes
    for (const x of open) if (x.c.patientId !== winner?.c.patientId) busy.set(x.c.patientId, winner ? winner.at : o.start);
  }
  return res;
}

function runDesk(w: ReturnType<typeof world>, seed: number): Result {
  const res = empty(), booked = new Set<string>(), busy = new Map<string, number>();
  let free = 0; // when the receptionist can next start on a slot
  const working = (t: number) => tod(t) >= ASSUME.open && tod(t) < ASSUME.close;
  const nextOpen = (t: number) => (working(t) ? t : tod(t) >= ASSUME.close ? dayOf(t) * 1440 + 1440 + ASSUME.open : dayOf(t) * 1440 + ASSUME.open);
  for (const o of w.openings) {
    res.openings++; res.freedMin += o.end - o.start;
    let t = nextOpen(Math.max(o.at, free)) + -Math.log(1 - draw(seed, "desk", o.id) || 1e-9) * ASSUME.deskDelayMeanMin;
    t = nextOpen(t);
    const { ranked } = rank({ dentistId: o.dentist, start: D(o.start), end: D(o.end) }, candidates(w, booked, busy, t), D(t), "UTC");
    let calls = 0;
    for (const r of ranked) {
      if (calls >= ASSUME.deskMaxCalls || t > o.start - 15 || !working(t)) break;
      calls++; t += ASSUME.callMin; res.deskMin += ASSUME.callMin;
      if (draw(seed, "pickup", r.c.patientId, o.id) >= ASSUME.pickupRate) continue;
      if (draw(seed, "accept", r.c.patientId, o.id) < ASSUME.acceptRate && t < o.start - r.c.travelMin) { book(res, o, r.c, t, booked); break; }
    }
    free = t;
  }
  return res;
}

function runNone(w: ReturnType<typeof world>): Result {
  const res = empty();
  for (const o of w.openings) { res.openings++; res.freedMin += o.end - o.start; }
  return res;
}

// ---------------------------------------------------------------- report

const median = (xs: number[]) => { if (!xs.length) return NaN; const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
function total(rs: Result[]) {
  const t = empty();
  for (const r of rs) { t.openings += r.openings; t.filled += r.filled; t.freedMin += r.freedMin; t.refilledMin += r.refilledMin; t.inr += r.inr; t.fillMins.push(...r.fillMins); t.messages += r.messages; t.deskMin += r.deskMin; }
  return t;
}

function runAll(over: Partial<typeof ASSUME> = {}) {
  Object.assign(ASSUME, over);
  const out = { none: [] as Result[], receptionist: [] as Result[], refill: [] as Result[] };
  for (let s = 1; s <= ASSUME.seeds; s++) {
    const w = world(s);
    out.none.push(runNone(w)); out.receptionist.push(runDesk(w, s)); out.refill.push(runRefill(w, s));
  }
  return { none: total(out.none), receptionist: total(out.receptionist), refill: total(out.refill) };
}

const defaults = { ...ASSUME };
const main = runAll();
const per = (x: number) => Math.round(x / defaults.seeds);
const fmtH = (m: number) => (Number.isNaN(m) ? "-" : m < 90 ? `${Math.round(m)} min` : `${(m / 60).toFixed(1)} h`);
const row = (name: string, t: ReturnType<typeof total>) =>
  `| ${name} | ${Math.round((t.filled / t.openings) * 100)}% | ${per(t.filled)} of ${per(t.openings)} | ₹${per(t.inr).toLocaleString("en-IN")} | ${fmtH(median(t.fillMins))} | ${per(t.deskMin)} min | ${per(t.messages)} |`;

const sens: string[] = [];
for (const acceptRate of [0.35, 0.55, 0.75]) for (const replyRate of [0.6, 0.85]) {
  Object.assign(ASSUME, defaults);
  const r = runAll({ acceptRate, replyRate, pickupRate: replyRate * (defaults.pickupRate / defaults.replyRate) });
  sens.push(`| ${acceptRate} | ${replyRate} | ${Math.round((r.receptionist.filled / r.receptionist.openings) * 100)}% | ${Math.round((r.refill.filled / r.refill.openings) * 100)}% | ₹${per(r.refill.inr - r.receptionist.inr).toLocaleString("en-IN")} |`);
}
Object.assign(ASSUME, defaults);

const md = `# Refill simulation

A two-dentist clinic, ${defaults.days} days, ${defaults.seeds} random seeds; numbers are per clinic-month (mean over seeds).
Each policy gets the same days, cancellations, waitlist and patient decisions, and uses Refill's real matcher.
**This is a simulation. Patient behaviour is assumed, not measured** — see the assumptions and the sensitivity table.

| Policy | Freed slots refilled | Slots | Revenue kept | Median time to refill | Front-desk time | WhatsApp messages |
|---|---|---|---|---|---|---|
${row("Leave it empty", main.none)}
${row("Receptionist phones the waitlist", main.receptionist)}
${row("Refill", main.refill)}

## Sensitivity (refilled share)

| Accept rate | Reply rate | Receptionist | Refill | Extra revenue with Refill / month |
|---|---|---|---|---|
${sens.join("\n")}

## Assumptions

\`\`\`json
${JSON.stringify(defaults, null, 2)}
\`\`\`

Not modelled: the cascade (a patient who moves up frees a later slot, which Refill also refills), patients on several waitlists, and receptionist calls outside working hours.
`;
writeFileSync("eval/simulation.md", md);
console.log(md.split("## Assumptions")[0]);
