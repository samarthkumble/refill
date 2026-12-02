import { db } from "@/lib/db";
import { handle } from "../_util";

export const dynamic = "force-dynamic";

/** Touches the database (keeps a free Supabase project awake) and reports queue health. */
export const GET = handle(async () => {
  const [r] = await (await db()).q<{ queued: number; failed: number }>(
    "select count(*) filter (where status = 'queued')::int as queued, count(*) filter (where status = 'failed')::int as failed from jobs");
  return { ok: true, ...r, at: new Date().toISOString() };
});
