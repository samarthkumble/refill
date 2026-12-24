import { db } from "@/lib/db";
import { createFullClinic } from "@/lib/demo";
import { handle } from "../_util";

export const dynamic = "force-dynamic";

/** A fresh, private copy of the fictional clinic for each visitor; `emergency` adds a slot kept for patients in pain. */
export const POST = handle(async (req: Request) => {
  const b = (await req.json().catch(() => ({}))) as { emergency?: boolean };
  const { clinicId } = await createFullClinic(await db(), { emergency: b?.emergency === true });
  return { clinicId };
});
