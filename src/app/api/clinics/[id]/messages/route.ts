import { after } from "next/server";
import { randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import { drain, receive } from "@/lib/workflow";
import { handle, uuid } from "../../../_util";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** The simulated phone posts here, as a WhatsApp webhook would. The reply arrives through the queue. */
export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const id = uuid((await ctx.params).id, "clinic");
  const b = (await req.json()) as { patientId?: string; body?: string; providerId?: string };
  const patientId = uuid(b.patientId, "patient");
  const body = String(b.body ?? "").trim();
  if (!body) throw new Error("message is empty");
  const d = await db();
  const [p] = await d.q("select 1 from patients where id = $1 and clinic_id = $2 and playable", [patientId, id]);
  if (!p) throw new Error("patient not found");
  const r = await receive(d, id, patientId, body, typeof b.providerId === "string" ? b.providerId.slice(0, 80) : randomUUID());
  after(() => drain(d, { clinicId: id, budgetMs: 45000 }));
  return r;
});
