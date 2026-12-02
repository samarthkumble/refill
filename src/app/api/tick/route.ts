import { db } from "@/lib/db";
import { drain } from "@/lib/workflow";
import { handle } from "../_util";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Called every minute by Supabase pg_cron (pg_net) so offer timers fire even when no console is open. */
export const GET = handle(async () => drain(await db(), { budgetMs: 40000 }));
