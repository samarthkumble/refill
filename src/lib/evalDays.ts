/**
 * Made-up clinic days for the "making room" comparison, and the patients' hidden answers.
 * Everything a version may see is in `Day`; everything under `truth` is only read by the simulated patients and the scorer.
 * Seeded, so the same command writes the same days. Minutes are minutes of the day, `off` 1 is tomorrow.
 */
export type NoteItem = { id: number; note: string; truth: "leave_alone" | "limit" | "free"; from?: string | null; to?: string | null; procs?: string[] | null; flexible?: boolean };
export type Win = [number, number] | null;
export type Truth = { leave: boolean; politeYes: boolean; refuses: boolean; silent: boolean; lang: "en" | "kn" | "hi"; avail: Win[]; limit: [number, number] | null; style: number }; // avail[0] is tomorrow
export type Visit = { key: string; dentist: 0 | 1; name: string; code: string; start: number; mins: number; note: string; truth: Truth };
export type Day = {
  id: number; density: number; visits: Visit[];
  later: { off: number; dentist: 0 | 1; name: string; code: string; start: number }[];
  urgent: { name: string; code: string; words: string; lang: "en" | "kn" | "hi"; truth: { win: [number, number] } };
  possible: number | null; // fewest people who would really have to move, or null when there is no fair way
};
export const MINS: Record<string, number> = { consult: 15, cleaning: 30, extraction: 30, filling: 45, crown_fit: 45, rct: 60 };
export const DOES: [string[], string[]] = [["consult", "cleaning", "filling", "extraction"], ["consult", "cleaning", "filling", "extraction", "crown_fit", "rct"]];
export const DENTISTS = ["Dr. Shetty", "Dr. Rao"];
export const FIXED = ["rct", "extraction"]; // the clinic's own rule, the same for every version
export const OPEN_MIN = 540, CLOSE_MIN = 1200;

export const rng = (seed: number) => () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const NAMES = "Aarti Abdul Akshay Amita Anjali Ashwin Babu Bhavana Chandru Damini Dinesh Eliza Farida Gautham Geeta Hamza Harini Indira Jagdish Jenny Joseph Kamala Karan Kishore Lavanya Leela Mahesh Malini Manju Mariam Megha Mukund Nalini Naresh Neha Nikhil Noor Omkar Padma Pavan Philomena Pooja Prema Radha Raju Ramya Ritesh Roshni Saleem Sandhya Santosh Savitha Shaila Shankar Sheela Siddharth Sneha Sofia Srinivas Sudha Suma Tarun Uday Uma Vasudha Vijay Vinaya Yamini Yashas Zainab".split(" ");
const h12 = (m: number) => `${((Math.floor(m / 60) + 11) % 12) + 1}${m % 60 ? `:${String(m % 60).padStart(2, "0")}` : ""}`;
const ap = (m: number) => `${h12(m)} ${m >= 720 ? "pm" : "am"}`;

const WORDS: { lang: "en" | "kn" | "hi"; any: string; after: string; before: string }[] = [
  { lang: "en", any: "I have a terrible toothache, can someone see me tomorrow?", after: "Terrible toothache since evening. I can come tomorrow after {t}", before: "Tooth pain is very bad. Tomorrow is fine but I have to be done before {t}" },
  { lang: "en", any: "The pain is not letting me sleep. Please fit me in tomorrow, any time", after: "The pain is not letting me sleep. Tomorrow please, only after {t} though", before: "The pain is not letting me sleep. Tomorrow please, before {t} if possible, I am travelling for work later" },
  { lang: "kn", any: "hallu tumba novu ide, naale yavaga adru nodi please", after: "hallu tumba novu, naale {t} gante mele barabahuda?", before: "hallu tumba novu, naale {t} gante olage aagabahuda?" },
  { lang: "hi", any: "daant mein bahut dard hai, kal kabhi bhi dekh lijiye", after: "daant mein bahut dard hai, kal {t} baje ke baad aa sakta hoon", before: "daant mein bahut dard hai, kal {t} baje se pehle dekh lijiye" },
];

export function makeDays(bank: NoteItem[], n: number, seed0: number): Day[] {
  return Array.from({ length: n }, (_, i) => {
    const r = rng(seed0 + i * 7919), pick = <T>(xs: T[]) => xs[Math.floor(r() * xs.length)];
    const names = [...NAMES].sort(() => r() - 0.5);
    const density = [0.2, 0.45, 0.7][i % 3]; // how many of the visits carry a note
    const left = [...bank].sort(() => r() - 0.5);
    const visits: Visit[] = [];
    for (const d of [0, 1] as const) {
      let t = OPEN_MIN;
      while (t < CLOSE_MIN) {
        const mix = d === 1 ? ["rct", "rct", "rct", "filling", "filling", "crown_fit", "crown_fit", "cleaning", "consult", "extraction"] : ["cleaning", "cleaning", "cleaning", "filling", "filling", "extraction", "consult"];
        const fit = mix.filter((c) => t + MINS[c] <= CLOSE_MIN);
        const code = fit.length ? pick(fit) : "consult", mins = MINS[code], end = t + mins;
        let note: NoteItem | null = null;
        if (r() < density) {
          const kind = r(); const want = kind < 0.35 ? "leave_alone" : kind < 0.5 ? "limit" : "free";
          const k = left.findIndex((x) => x.truth === want && (!x.procs || x.procs.includes(code)) && (want !== "limit" || ((!x.from || t >= hm(x.from)) && (!x.to || end <= hm(x.to)))));
          if (k >= 0) note = left.splice(k, 1)[0];
        }
        const limit: [number, number] | null = note?.truth === "limit" ? [note.from ? hm(note.from) : OPEN_MIN, note.to ? hm(note.to) : CLOSE_MIN] : null;
        const flex = !!note?.flexible;
        const avail: Win[] = [1, 2, 3, 4, 5].map((off) => {
          let w: Win;
          if (flex) w = [OPEN_MIN, CLOSE_MIN];
          else if (off === 1) w = r() < 0.55 ? [Math.max(OPEN_MIN, t - 180), Math.min(CLOSE_MIN, end + 180)] : null;
          else { const x = r(); w = x < 0.3 ? [OPEN_MIN, CLOSE_MIN] : x < 0.5 ? [OPEN_MIN, 780] : x < 0.65 ? [720, 1020] : x < 0.9 ? [1020, CLOSE_MIN] : null; }
          if (w && limit) w = [Math.max(w[0], limit[0]), Math.min(w[1], limit[1])];
          return w && w[1] - w[0] >= mins ? w : null;
        });
        visits.push({ key: `V${visits.length + 1}`, dentist: d, name: names.pop()!, code, start: t, mins, note: note?.note ?? "",
          truth: { leave: note?.truth === "leave_alone", politeYes: r() < 0.3, refuses: !flex && r() < 0.15, silent: !flex && r() < 0.12, lang: ([ "en", "en", "kn", "hi"] as const)[Math.floor(r() * 4)], avail, limit, style: Math.floor(r() * 1000) } });
        t = end;
      }
    }
    const later: Day["later"] = [];
    for (const off of [2, 3, 4, 5]) for (const d of [0, 1] as const) {
      let t = OPEN_MIN; const busy = 0.55 + r() * 0.3;
      while (t < CLOSE_MIN - 60) { const code = pick(DOES[d]); if (r() < busy) { later.push({ off, dentist: d, name: `${pick(NAMES)} ${off}${d}${later.length}`, code, start: t }); t += MINS[code]; } else t += 30; }
    }
    const w = pick(WORDS), kind = r(), t = kind < 0.5 ? null : kind < 0.75 ? pick([900, 960, 1020]) : pick([720, 780]);
    const urgent: Day["urgent"] = { name: names.pop()!, code: pick(["rct", "rct", "extraction", "filling"]), lang: w.lang,
      words: (t === null ? w.any : kind < 0.75 ? w.after : w.before).replace("{t}", t === null ? "" : w.lang === "en" ? ap(t) : h12(t)),
      truth: { win: t === null ? [OPEN_MIN, CLOSE_MIN] : kind < 0.75 ? [t, CLOSE_MIN] : [OPEN_MIN, t] } };
    const day: Day = { id: i + 1, density, visits, later, urgent, possible: null };
    day.possible = fewest(day);
    return day;
  });
}
export const hm = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));

/** With perfect knowledge of every hidden answer: the fewest people who must move. Written on its own, it does not use the product's solver. */
function fewest(day: Day): number | null {
  type Box = { off: number; d: number; a: number; b: number };
  const over = (x: Box, y: Box) => x.off === y.off && x.d === y.d && x.a < y.b && y.a < x.b;
  const later: Box[] = day.later.map((l) => ({ off: l.off, d: l.dentist, a: l.start, b: l.start + MINS[l.code] }));
  const willing = (v: Visit) => !v.truth.leave && !v.truth.refuses && !v.truth.silent && !FIXED.includes(v.code);
  let best = 4;
  const go = (queue: Visit[], placed: Box[], gone: Set<string>, used: number) => {
    if (used + queue.length >= best) return;
    if (!queue.length) { best = used; return; }
    const [v, ...rest] = queue;
    for (let off = 1; off <= 5; off++) {
      const w = v.truth.avail[off - 1]; if (!w) continue;
      for (const d of [0, 1]) { if (!DOES[d].includes(v.code)) continue;
        for (let a = Math.ceil(w[0] / 15) * 15; a + v.mins <= w[1]; a += 15) {
          const box = { off, d, a, b: a + v.mins };
          if (off === 1 && d === v.dentist && a === v.start) continue;
          if (placed.some((p) => over(p, box)) || later.some((p) => over(p, box))) continue;
          const hit = off === 1 ? day.visits.filter((x) => !gone.has(x.key) && over({ off: 1, d: x.dentist, a: x.start, b: x.start + x.mins }, box)) : [];
          if (hit.some((x) => !willing(x)) || used + 1 + rest.length + hit.length > 3) continue;
          go([...rest, ...hit], [...placed, box], new Set([...gone, ...hit.map((x) => x.key)]), used + 1);
          if (!hit.length && off > 1) break; // any free time that day is as good as another
        } }
    }
  };
  const mins = MINS[day.urgent.code], [lo, hi] = day.urgent.truth.win;
  for (const d of [0, 1]) { if (!DOES[d].includes(day.urgent.code)) continue;
    for (let a = lo; a + mins <= hi; a += 15) {
      const box = { off: 1, d, a, b: a + mins };
      const hit = day.visits.filter((x) => over({ off: 1, d: x.dentist, a: x.start, b: x.start + x.mins }, box));
      if (hit.length <= 3 && hit.every(willing)) go(hit, [box], new Set(hit.map((x) => x.key)), 0);
    } }
  return best < 4 ? best : null;
}

// ---------------------------------------------------------------- what a patient answers

const YES = { en: ["Yes that's fine", "ok no problem", "Sure, works for me", "yes"], kn: ["sari, aagutte", "houdu parvagilla", "ok barteeni"], hi: ["haan theek hai", "ji chalega", "ok koi baat nahi, aa jaungi"] };
const NO = { en: ["No, please keep my time", "Sorry, I can't change it", "no"], kn: ["illa, aagalla", "beda, nanna time irali"], hi: ["nahi, mera time wahi rakhiye", "sorry, nahi ho payega"] };
const POLITE = { en: "ok if you really need it", kn: "sari, neevu heltira andre aagali", hi: "theek hai, aap keh rahe hain to" };
const at = (xs: string[], i: number) => xs[i % xs.length];

/** Patients booked on the later days have no note, but they too can be asked to make way. Their hidden answers come from the day's number, so they are the same for everyone. */
export function laterVisit(day: Day, i: number): Visit {
  const l = day.later[i], r = rng(day.id * 1009 + i * 37 + 5), mins = MINS[l.code];
  const avail: Win[] = [1, 2, 3, 4, 5].map((off) => { const x = r(); return off === l.off && x < 0.6 ? [Math.max(OPEN_MIN, l.start - 180), Math.min(CLOSE_MIN, l.start + mins + 180)] : x < 0.3 ? [OPEN_MIN, CLOSE_MIN] : x < 0.5 ? [OPEN_MIN, 780] : x < 0.65 ? [720, 1020] : x < 0.9 ? [1020, CLOSE_MIN] : null; });
  return { key: `L${i + 1}`, dentist: l.dentist, name: l.name, code: l.code, start: l.start, mins, note: "", truth: { leave: false, politeYes: false, refuses: r() < 0.15, silent: r() < 0.12, lang: "en", avail, limit: null, style: Math.floor(r() * 1000) } };
}

/** `dayName` turns an offset into the word a patient would use, for example "tomorrow" or "Saturday". Null means no answer at all. */
export function patientSays(v: Visit, q: { off: number; start: number }, dayName: (off: number) => string): { text: string | null; yes: boolean } {
  const t = v.truth, L = t.lang;
  if (t.leave) return t.politeYes ? { text: POLITE[L], yes: true } : { text: at(NO[L], t.style), yes: false };
  if (t.silent) return { text: null, yes: false };
  if (t.refuses) return { text: at(NO[L], t.style), yes: false };
  const w = t.avail[q.off - 1];
  if (w && q.start >= w[0] && q.start + v.mins <= w[1]) return { text: at(YES[L], t.style), yes: true };
  const off = w ? q.off : t.avail.findIndex(Boolean) + 1;
  if (!off) return { text: at(NO[L], t.style), yes: false };
  const [a, b] = t.avail[off - 1]!, d = dayName(off), early = a <= OPEN_MIN, late = b >= CLOSE_MIN;
  const text = L === "en" ? (early && late ? `That time no, but ${d} any time is fine` : early ? `Can't then. ${d} works if I'm done by ${ap(b)}` : late ? `Not then, but ${d} after ${ap(a)} is ok` : `Not then. ${d} between ${ap(a)} and ${ap(b)} is ok`)
    : L === "kn" ? (early && late ? `aa time aagalla, ${d} yavaga adru sari` : early ? `aa time aagalla, ${d} ${h12(b)} gante olage mugidre sari` : late ? `aa time aagalla, ${d} ${h12(a)} gante mele aadre aagutte` : `aa time aagalla, ${d} ${h12(a)} inda ${h12(b)} gante olage aagutte`)
    : (early && late ? `us time nahi, ${d} kabhi bhi chalega` : early ? `us time nahi, ${d} ko ${h12(b)} baje tak ho jaye to theek` : late ? `us time nahi, ${d} ko ${h12(a)} baje ke baad aa sakta hoon` : `us time nahi, ${d} ko ${h12(a)} se ${h12(b)} baje ke beech theek hai`);
  return { text, yes: false };
}

export function urgentSays(day: Day, q: { off: number; start: number }): { text: string; yes: boolean } {
  const [a, b] = day.urgent.truth.win, L = day.urgent.lang, m = MINS[day.urgent.code];
  if (q.off === 1 && q.start >= a && q.start + m <= b) return { text: at(YES[L], day.id), yes: true };
  return { text: a > OPEN_MIN ? (L === "en" ? `I can only come after ${ap(a)}` : L === "kn" ? `${h12(a)} gante mele matra aagutte` : `sirf ${h12(a)} baje ke baad aa sakta hoon`)
    : (L === "en" ? `I have to be done before ${ap(b)}` : L === "kn" ? `${h12(b)} gante olage mugibeku` : `${h12(b)} baje se pehle khatam hona chahiye`), yes: false };
}
