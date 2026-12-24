import { randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import { createFullClinic } from "@/lib/demo";
import { approveCase, askAnyway, deskSays } from "@/lib/room";
import { clinicState } from "@/lib/state";
import { drain, receive } from "@/lib/workflow";
import { handle } from "../../_util";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/**
 * Plays a short story in a fresh demo clinic with the real AI and returns what happened after every step, to check a
 * preview before it goes live. Steps are separated by "|": "Arjun: text" is a message from a patient, "dont Kavya" and
 * "fine Mohan" are the front desk, "anyway" and "approve" are the buttons. Disabled in production.
 */
export const GET = handle(async (req: Request) => {
  if (process.env.VERCEL_ENV === "production") throw new Error("not found");
  const u = new URL(req.url), d = await db();
  const { clinicId, ids } = await createFullClinic(d, { emergency: u.searchParams.has("emergency") });
  const full = (n: string) => { const k = Object.keys(ids).find((x) => x.startsWith(n)); if (!k) throw new Error(`nobody called ${n}`); return k; };
  const out: unknown[] = [];
  for (const step of (u.searchParams.get("steps") ?? "").split("|").map((x) => x.trim()).filter(Boolean)) {
    const before = (await clinicState(d, clinicId))!, k0 = before.cases[0];
    const visit = (n: string) => before.appointments.find((a) => a.patient === full(n) && a.status === "booked")!.id;
    const [word, name] = step.split(" ");
    if (step === "approve") await approveCase(d, clinicId, k0.id);
    else if (step === "anyway") await askAnyway(d, clinicId, k0.id);
    else if (word === "dont" || word === "fine") await deskSays(d, clinicId, visit(name), word === "fine");
    else await receive(d, clinicId, ids[full(step.slice(0, step.indexOf(":")))], step.slice(step.indexOf(":") + 1).trim(), randomUUID());
    await drain(d, { clinicId, budgetMs: 25_000 });
    const s = (await clinicState(d, clinicId))!, k = s.cases[0];
    out.push({ step, case: k && { status: k.status, kind: k.code, start: k.start, consent: k.consent, lastResort: k.lastResort?.map((x) => x.name) ?? null },
      asks: k?.asks.map((a) => `${a.patient} ${a.status} ${a.start}`), leftAlone: s.appointments.filter((a) => a.leave && a.status === "booked").map((a) => `${a.patient}: ${a.leave}`),
      log: s.trace.filter((t) => !before.trace.some((b) => b.id === t.id)).map((t) => t.summary).reverse() });
  }
  return { clinicId, out };
});
