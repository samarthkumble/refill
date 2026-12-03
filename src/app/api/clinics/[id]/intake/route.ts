import { after } from "next/server";
import { db } from "@/lib/db";
import { readIntake } from "@/lib/intake";
import { trace } from "@/lib/workflow";
import { handle, uuid } from "../../../_util";

export const dynamic = "force-dynamic";

const PROCS = ["consult", "cleaning", "extraction", "filling", "crown_fit", "rct"];

/**
 * step "read": the intake agent turns a free-text note into fields for the receptionist to check.
 * step "add": the receptionist confirms; a new patient is created and joins the waitlist (and gets a phone in the demo).
 */
export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const id = uuid((await ctx.params).id, "clinic");
  const b = (await req.json()) as { step?: string; note?: string; name?: string; lang?: string; fields?: Record<string, unknown> };
  const d = await db();
  if (b.step === "read") {
    const note = String(b.note ?? "").trim();
    if (note.length < 5) throw new Error("write a short note first");
    const r = await readIntake(d, id, note);
    await trace(d, { clinicId: id, actor: "intake", kind: r.ok ? "read" : "read_failed", ms: r.ms,
      summary: r.ok ? `Read waitlist note: ${r.value.procedure}, ${r.value.windows.length ? `${r.value.windows.length} time window(s)` : "any time"}, urgency ${r.value.urgency}${r.value.warnings.length ? `; ${r.value.warnings.length} warning(s)` : ""}` : `Could not read the note (${r.error}); fill the fields by hand`,
      data: r.ok ? r.value : { error: r.error } });
    return r;
  }
  if (b.step === "add") {
    const f = b.fields ?? {};
    const name = String(b.name ?? "").trim().slice(0, 60);
    if (!name) throw new Error("patient name is required");
    const lang = ["en", "kn", "hi", "es", "fr", "de"].includes(String(b.lang)) ? String(b.lang) : "en";
    const proc = String(f.procedure);
    if (!PROCS.includes(proc)) throw new Error("unknown procedure");
    const windows = Array.isArray(f.windows) ? f.windows : [];
    const urgency = Math.min(3, Math.max(1, Number(f.urgency) || 1));
    const travel = Math.min(240, Math.max(0, Number(f.travelMin ?? 45) || 45));
    const dentistId = typeof f.dentistId === "string" && f.dentistId ? uuid(f.dentistId, "dentist") : null;
    const [{ n }] = await d.q<{ n: number }>("select count(*)::int as n from patients where clinic_id = $1", [id]);
    if (n > 60) throw new Error("this demo clinic is full; open a new demo");
    const [p] = await d.q<{ id: string }>(
      "insert into patients (clinic_id, name, phone, lang, travel_min, playable) values ($1, $2, $3, $4, $5, true) returning id",
      [id, name, `+91 90000 ${String(50000 + n)}`, lang, travel]);
    await d.q(
      "insert into waitlist (clinic_id, patient_id, procedure_code, dentist_id, windows, notes, urgency) values ($1, $2, $3, $4, $5, $6, $7)",
      [id, p.id, proc, dentistId, JSON.stringify(windows), String(b.note ?? "").slice(0, 400), urgency]);
    await trace(d, { clinicId: id, actor: "receptionist", kind: "waitlist_add", summary: `Added ${name} to the waitlist (${proc})` });
    // a new waitlist entry may fit a slot that is still waiting for a yes
    const live = await d.q<{ id: string; wave: number }>("select id, wave from openings where clinic_id = $1 and status = 'unfilled' and lower(during) > now()", [id]);
    for (const o of live) {
      await d.q("update openings set status = 'offering' where id = $1", [o.id]);
      await d.q("insert into jobs (clinic_id, kind, payload) values ($1, 'wave', $2)", [id, JSON.stringify({ openingId: o.id, wave: o.wave + 1 })]);
    }
    after(async () => {
      const { drain } = await import("@/lib/workflow");
      await drain(d, { clinicId: id, budgetMs: 20000 });
    });
    return { patientId: p.id };
  }
  throw new Error("unknown step");
});
