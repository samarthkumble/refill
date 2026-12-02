import { db } from "@/lib/db";
import { clinicState } from "@/lib/state";
import { drain } from "@/lib/workflow";
import { handle, uuid } from "../../../_util";

export const dynamic = "force-dynamic";

/** The console polls this. Each poll also runs this clinic's due jobs (offer timers), so nothing waits on a cron. */
export const GET = handle(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const id = uuid((await ctx.params).id, "clinic");
  const d = await db();
  await drain(d, { clinicId: id, budgetMs: 2500 });
  return clinicState(d, id);
});
