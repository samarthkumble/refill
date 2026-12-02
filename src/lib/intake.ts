import { z } from "zod";
import type { Db } from "./db";
import { callModel } from "./llm";
import type { Window } from "./match";
import { toMin } from "./time";

/** Turns a receptionist's free-text waitlist note into checked, structured constraints. */
const Schema = z.object({
  procedure: z.enum(["consult", "cleaning", "extraction", "filling", "crown_fit", "rct"]),
  dentist: z.string().nullable().describe("Dentist name if the note asks for one, else null"),
  windows: z.array(z.object({
    days: z.array(z.number()).describe("ISO weekdays the patient can come: 1=Mon ... 7=Sun"),
    from: z.string().describe("HH:MM 24-hour"),
    to: z.string().describe("HH:MM 24-hour"),
  })).describe("When they can come. Empty list means any time the clinic is open."),
  urgency: z.number().describe("1 routine, 2 soon (discomfort), 3 urgent (pain, swelling)"),
  travel_min: z.number().nullable().describe("Minutes of notice they need to reach the clinic, if stated"),
});

export const INTAKE_PROMPT_VERSION = "intake-v1";

const SYSTEM = `You turn a dental receptionist's waitlist note into structured fields. The clinic is open 09:00-20:00, Monday to Sunday.
Procedures: consult (check-up, consultation), cleaning (scaling, polishing), extraction, filling, crown_fit (crown or cap fitting), rct (root canal).
"Weekdays" are days 1-5; "weekends" 6-7; "evenings" 16:00-20:00; "mornings" 09:00-13:00; "afternoons" 13:00-16:00.
"Not Thursdays" removes day 4. Only include constraints the note states.`;

export type IntakeResult = {
  procedure: string; dentistId: string | null; dentistName: string | null; windows: Window[]; urgency: 1 | 2 | 3;
  travelMin: number | null; warnings: string[];
};

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Code checks every field the model returns; anything invalid is dropped with a warning the receptionist sees. */
export function validateIntake(v: z.infer<typeof Schema>, dentists: { id: string; name: string }[]): IntakeResult {
  const warnings: string[] = [];
  const windows: Window[] = [];
  for (const w of v.windows) {
    const days = [...new Set(w.days.filter((d) => Number.isInteger(d) && d >= 1 && d <= 7))].sort();
    if (!days.length || !HHMM.test(w.from) || !HHMM.test(w.to) || toMin(w.from) >= toMin(w.to)) {
      warnings.push(`ignored an unreadable time window (${JSON.stringify(w)})`);
      continue;
    }
    windows.push({ days, from: w.from < "09:00" ? "09:00" : w.from, to: w.to > "20:00" ? "20:00" : w.to });
  }
  let dentist: { id: string; name: string } | undefined;
  if (v.dentist) {
    const key = v.dentist.toLowerCase().replace(/^dr\.?\s*/, "").trim();
    dentist = dentists.find((d) => d.name.toLowerCase().includes(key));
    if (!dentist) warnings.push(`no dentist called "${v.dentist}" here; any dentist will do`);
  }
  const urgency = (Math.min(3, Math.max(1, Math.round(v.urgency))) as 1 | 2 | 3);
  const travel = v.travel_min != null && v.travel_min >= 0 && v.travel_min <= 240 ? Math.round(v.travel_min) : null;
  return { procedure: v.procedure, dentistId: dentist?.id ?? null, dentistName: dentist?.name ?? null, windows, urgency, travelMin: travel, warnings };
}

export async function readIntake(db: Db, clinicId: string, note: string) {
  const dentists = await db.q<{ id: string; name: string }>("select id, name from dentists where clinic_id = $1", [clinicId]);
  const r = await callModel({ db, schema: Schema, system: SYSTEM, prompt: `Note: """${note.slice(0, 800)}"""`, promptVersion: INTAKE_PROMPT_VERSION });
  if (!r.ok) return { ok: false as const, error: r.error, ms: r.ms };
  return { ok: true as const, value: validateIntake(r.value, dentists), ms: r.ms, cached: r.cached };
}
