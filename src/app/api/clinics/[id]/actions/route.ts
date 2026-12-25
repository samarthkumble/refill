import { after } from "next/server";
import { db } from "@/lib/db";
import { cancelAppointment, drain, markNoShow, trace } from "@/lib/workflow";
import { approveCase, askAnyway, declineCase, deskSays, startCase } from "@/lib/room";
import { handle, uuid } from "../../../_util";

export const dynamic = "force-dynamic";

/** Front-desk actions and demo settings. */
export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const id = uuid((await ctx.params).id, "clinic");
  const b = (await req.json()) as { type?: string; appointmentId?: string; caseId?: string; patientId?: string; ask?: boolean; chaos?: number; ttlSec?: number; alarmId?: number };
  const d = await db();
  const [c] = await d.q<{ demo: boolean }>("select demo from clinics where id = $1", [id]);
  if (!c) throw new Error("clinic not found");
  let out: unknown = { ok: true };
  if (b.type === "free") out = { openingId: await cancelAppointment(d, id, uuid(b.appointmentId, "appointment"), "manual") };
  else if (b.type === "no_show") out = { openingId: await markNoShow(d, id, uuid(b.appointmentId, "appointment")) };
  else if (b.type === "approve_case") out = await approveCase(d, id, uuid(b.caseId, "case")); // the dentist
  else if (b.type === "stop_case") out = await declineCase(d, id, uuid(b.caseId, "case"));
  else if (b.type === "desk_says") out = await deskSays(d, id, uuid(b.appointmentId, "appointment"), b.ask === true); // a person corrects what the AI read
  else if (b.type === "ask_anyway") out = await askAnyway(d, id, uuid(b.caseId, "case"));
  else if (b.type === "called") { // the front desk has phoned someone who reported a danger sign
    const [t] = await d.q<{ pid: string; patient: string }>("select data->>'patientId' as pid, data->>'patient' as patient from trace where id = $1 and clinic_id = $2 and kind = 'emergency'", [Math.trunc(Number(b.alarmId)) || 0, id]);
    if (!t) throw new Error("warning not found");
    await trace(d, { clinicId: id, actor: "receptionist", kind: "called", summary: `The front desk has called ${t.patient}`, data: { patientId: t.pid, upTo: Math.trunc(Number(b.alarmId)) } });
  } else if (b.type === "make_room") {
    const [p] = await d.q("select 1 from patients where id = $1 and clinic_id = $2", [uuid(b.patientId, "patient"), id]);
    if (!p) throw new Error("patient not found");
    out = { caseId: await startCase(d, id, uuid(b.patientId, "patient"), "Marked urgent by the front desk") };
  } else if (b.type === "settings" && c.demo) {
    const chaos = Math.min(0.9, Math.max(0, Number(b.chaos ?? 0)));
    const ttl = Math.min(900, Math.max(60, Math.round(Number(b.ttlSec ?? 180))));
    await d.q("update clinics set chaos_llm_fail_rate = $2, offer_ttl_sec = $3 where id = $1", [id, chaos, ttl]);
  } else throw new Error("unknown action");
  after(() => drain(d, { clinicId: id, budgetMs: 30000 }));
  return out;
});
