/** Clinic-local time helpers. Clinics keep their own IANA zone; servers run in UTC. */

const formatters = new Map<string, Intl.DateTimeFormat>(); // building one is slow; the solver asks thousands of times
const parts = (d: Date, tz: string) => {
  let f = formatters.get(tz);
  if (!f) formatters.set(tz, f = new Intl.DateTimeFormat("en-GB", {
    timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", weekday: "short", hourCycle: "h23",
  }));
  const o: Record<string, string> = {};
  for (const p of f.formatToParts(d)) o[p.type] = p.value;
  return o;
};

const ISO_DAY: Record<string, number> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };

/** Weekday (1 = Monday), "HH:MM" and "YYYY-MM-DD" of an instant in the clinic's zone. */
export function local(d: Date, tz: string) {
  const o = parts(d, tz);
  return { isoDay: ISO_DAY[o.weekday], hhmm: `${o.hour}:${o.minute}`, date: `${o.year}-${o.month}-${o.day}` };
}

/** The instant at a clinic-local date and time ("2026-12-04", "17:30"). */
export function at(date: string, hhmm: string, tz: string): Date {
  const guess = new Date(`${date}T${hhmm}:00Z`);
  const shown = local(guess, tz);
  const shownAsUtc = new Date(`${shown.date}T${shown.hhmm}:00Z`);
  return new Date(guess.getTime() - (shownAsUtc.getTime() - guess.getTime()));
}

export const addMin = (d: Date, m: number) => new Date(d.getTime() + m * 60_000);
export const minutesBetween = (a: Date, b: Date) => Math.round((b.getTime() - a.getTime()) / 60_000);
export const toMin = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

const LOCALE = { en: "en-IN", kn: "kn-IN", hi: "hi-IN", es: "es-ES", fr: "fr-FR", de: "de-DE" } as const;
export type Lang = keyof typeof LOCALE;

/** "5:30 pm" style time, digits kept Latin (how clinics write on WhatsApp). */
export function fmtTime(d: Date, tz: string, lang: Lang = "en") {
  if (lang === "es" || lang === "fr" || lang === "de") // these patients read a 24-hour clock
    return new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);
  return new Intl.DateTimeFormat("en-IN", { timeZone: tz, hour: "numeric", minute: "2-digit", hour12: true }).format(d);
}

/** "Thu, 3 Dec" in the patient's language. */
export function fmtDay(d: Date, tz: string, lang: Lang = "en") {
  return new Intl.DateTimeFormat(LOCALE[lang], { timeZone: tz, weekday: "short", day: "numeric", month: "short", numberingSystem: "latn" }).format(d);
}

/** Whole calendar days from a to b in the clinic's zone. */
export function dayDiff(a: Date, b: Date, tz: string) {
  const da = new Date(local(a, tz).date), dbb = new Date(local(b, tz).date);
  return Math.round((dbb.getTime() - da.getTime()) / 86_400_000);
}
