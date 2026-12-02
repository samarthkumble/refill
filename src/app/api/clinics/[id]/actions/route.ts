import { after } from "next/server";
import { db } from "@/lib/db";
import { cancelAppointment, drain, markNoShow } from "@/lib/workflow";
import { handle, uuid } from "../../../_util";

export const dynamic = "force-dynamic";

/** Front-desk actions and demo settings. */
export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const id = uuid((await ctx.params).id, "clinic");
  const b = (await req.json()) as { type?: string; appointmentId?: string; chaos?: number; ttlSec?: number };
  const d = await db();
  const [c] = await d.q<{ demo: boolean }>("select demo from clinics where id = $1", [id]);
  if (!c) throw new Error("clinic not found");
  let out: unknown = { ok: true };
  if (b.type === "free") out = { openingId: await cancelAppointment(d, id, uuid(b.appointmentId, "appointment"), "manual") };
  else if (b.type === "no_show") out = { openingId: await markNoShow(d, id, uuid(b.appointmentId, "appointment")) };
  else if (b.type === "settings" && c.demo) {
    const chaos = Math.min(0.9, Math.max(0, Number(b.chaos ?? 0)));
    const ttl = Math.min(900, Math.max(60, Math.round(Number(b.ttlSec ?? 180))));
    await d.q("update clinics set chaos_llm_fail_rate = $2, offer_ttl_sec = $3 where id = $1", [id, chaos, ttl]);
  } else throw new Error("unknown action");
  after(() => drain(d, { clinicId: id, budgetMs: 30000 }));
  return out;
});
