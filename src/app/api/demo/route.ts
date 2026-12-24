import { db } from "@/lib/db";
import { createFullClinic } from "@/lib/demo";
import { handle } from "../_util";

export const dynamic = "force-dynamic";

/** A fresh, private copy of the fictional clinic for each visitor. */
export const POST = handle(async () => {
  const { clinicId } = await createFullClinic(await db());
  return { clinicId };
});
