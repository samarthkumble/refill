import { pgliteDb } from "@/lib/db";
import { loadRows, runModel } from "@/lib/evalTriage";
import { handle } from "../../_util";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Runs the triage model over the labelled set and returns its predictions plus the recorded model outputs,
 * which are committed so `npm run eval` reproduces the numbers without a key. Disabled in production.
 */
export const GET = handle(async (req: Request) => {
  if (process.env.VERCEL_ENV === "production") throw new Error("not found");
  const u = new URL(req.url);
  const from = Number(u.searchParams.get("from") ?? 0), to = Number(u.searchParams.get("to") ?? 150);
  const set = u.searchParams.get("set") === "holdout" ? "holdout" : "main";
  const pace = Math.min(10000, Number(u.searchParams.get("pace") ?? 4500));
  const db = await pgliteDb();
  const rows = loadRows(set).slice(from, to);
  const t0 = Date.now();
  const preds = await runModel(db, rows, 1, pace);
  const cache = await db.q<{ key: string; output: unknown }>("select key, output from llm_cache");
  return { ms: Date.now() - t0, preds, cache };
});
