import { describe, expect, it } from "vitest";
import { check, NO_FACTS, solve, type Booking, type Facts, type Need, type World } from "../src/lib/solver";
import { addMin, at, local } from "../src/lib/time";

const tz = "Asia/Kolkata";
const D1 = "2026-12-28", D2 = "2026-12-29";
const T = (d: string, h: string) => at(d, h, tz);
const bk = (id: string, dentistId: string, d: string, h: string, minutes: number, code = "cleaning", x: Partial<Booking> = {}): Booking =>
  ({ id, patientId: `p-${id}`, name: id, dentistId, code, proc: code, start: T(d, h), end: addMin(T(d, h), minutes), note: "", travelMin: 30, fixed: null, ...x });
const world = (bookings: Booking[], x: Partial<World> = {}): World => ({
  now: T("2026-12-27", "21:00"), tz, open: "09:00", close: "12:00", days: [D1, D2],
  dentists: [{ id: "rao", name: "Dr. Rao", does: null }, { id: "shetty", name: "Dr. Shetty", does: ["cleaning", "filling", "consult"] }], bookings, holds: [], ...x });
const need = (x: Partial<Need> = {}): Need => ({ patientId: "arjun", code: "rct", minutes: 60, dentistId: null, earliest: T(D1, "09:00"), latest: T(D1, "12:00"), ...x });

// tomorrow: both dentists are full from 9 to 12
const full = [
  bk("A", "rao", D1, "09:00", 60, "rct", { fixed: "root canal" }), bk("B", "rao", D1, "10:00", 60, "filling"), bk("C", "rao", D1, "11:00", 60, "crown_fit"),
  bk("E", "shetty", D1, "09:00", 60, "filling"), bk("F", "shetty", D1, "10:00", 60), bk("G", "shetty", D1, "11:00", 60),
];

describe("solver", () => {
  it("makes room by moving one person, and never the fixed one", () => {
    const [p] = solve(world(full), need(), NO_FACTS());
    expect(p.moves.map((m) => m.bookingId)).toEqual(["B"]);
    expect(p.urgent).toMatchObject({ dentistId: "rao", start: T(D1, "10:00") });
    expect(check(world(full), need(), NO_FACTS(), p)).toEqual([]);
  });

  it("uses a free slot without asking anyone", () => {
    const w = world(full.filter((b) => b.id !== "C"));
    const [p] = solve(w, need(), NO_FACTS());
    expect(p.moves).toEqual([]);
    expect(p.urgent.start).toEqual(T(D1, "11:00"));
  });

  it("finds a chain: B can only come tomorrow, so F moves to make room for B", () => {
    const facts: Facts = { refused: ["C"], avoid: [], limits: { B: [{ days: [D1] }], E: [{ days: [D1] }] } };
    const [p] = solve(world(full), need(), facts);
    expect(p.moves).toHaveLength(2);
    const b = p.moves.find((m) => m.bookingId === "B")!;
    expect(b.dentistId).toBe("shetty");
    expect(local(b.start, tz).date).toBe(D1);
    expect(check(world(full), need(), facts, p)).toEqual([]);
  });

  it("says there is no way when everyone who could move has refused", () => {
    expect(solve(world(full), need(), { refused: ["B", "C"], avoid: [], limits: {} })).toEqual([]);
  });

  it("keeps a move someone already agreed to", () => {
    const agreed = { bookingId: "B", dentistId: "rao", start: T(D2, "11:00"), end: T(D2, "12:00") };
    const p = solve(world(full), need(), NO_FACTS(), { agreed: [agreed] })[0];
    expect(p.moves).toEqual([agreed]);
  });

  it("the checker catches a broken plan the solver would never make", () => {
    const [p] = solve(world(full), need(), NO_FACTS());
    const m = p.moves[0];
    const f: Facts = { refused: [], avoid: [], limits: { B: [{ from: "11:00" }] } };
    expect(check(world(full), need(), { ...NO_FACTS(), refused: ["B"] }, p).join()).toMatch(/already said no/);
    expect(check(world(full), need(), f, { ...p, moves: [{ ...m, start: T(D2, "09:00"), end: T(D2, "10:00") }] }).join()).toMatch(/does not work/);
    expect(check(world(full), need(), NO_FACTS(), { ...p, moves: [{ ...m, dentistId: "shetty", start: T(D1, "10:00"), end: T(D1, "11:00") }] }).join()).toMatch(/overlap/);
    expect(check(world(full), need(), NO_FACTS(), { ...p, moves: [] }).join()).toMatch(/overlap/);
    expect(check(world(full), need(), NO_FACTS(), { ...p, urgent: { ...p.urgent, dentistId: "shetty" } }).join()).toMatch(/does not do/);
  });

  it("2,000 random clinics: every plan passes the separate checker, and sampled one-move answers are never missed", () => {
    let seed = 7; const r = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
    let solved = 0, none = 0;
    for (let k = 0; k < 2000; k++) {
      const bs: Booking[] = [];
      for (const d of [D1, D2]) for (const den of ["rao", "shetty"]) for (let m = 0; m < 180;) {
        const len = [30, 45, 60][Math.floor(r() * 3)];
        if (m + len <= 180 && r() < 0.85) bs.push(bk(`${bs.length}`, den, d, `${String(9 + Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`, len, "cleaning", { fixed: r() < 0.3 ? "fixed" : null }));
        m += len;
      }
      const facts: Facts = { refused: bs.filter(() => r() < 0.1).map((b) => b.id), avoid: [], limits: Object.fromEntries(bs.filter(() => r() < 0.2).map((b) => [b.id, [{ from: "10:00" }]])) };
      const w = world(bs), n = need();
      const plans = solve(w, n, facts);
      for (const p of plans) expect(check(w, n, facts, p)).toEqual([]);
      if (plans.length) solved++; else none++;
      if (!plans.length) { // brute force: no plan with zero or one move may exist
        const slots = [];
        for (let m = 0; m <= 120; m += 15) slots.push(addMin(T(D1, "09:00"), m));
        for (const s of slots) {
          const u = { dentistId: "rao", start: s, end: addMin(s, 60) };
          expect(check(w, n, facts, { urgent: u, moves: [], cost: 0 })).not.toEqual([]);
          for (const b of bs) for (const d of [D1, D2]) for (const den of ["rao", "shetty"]) for (let m = 0; m < 180; m += 15) {
            const st = addMin(T(d, "09:00"), m), mv = { bookingId: b.id, dentistId: den, start: st, end: new Date(st.getTime() + (b.end.getTime() - b.start.getTime())) };
            if (r() < 0.02) expect(check(w, n, facts, { urgent: u, moves: [mv], cost: 0 })).not.toEqual([]);
          }
        }
      }
    }
    console.log(JSON.stringify({ solved, none }));
    expect(solved).toBeGreaterThan(200);
    expect(none).toBeGreaterThan(50);
  }, 120_000);
});
