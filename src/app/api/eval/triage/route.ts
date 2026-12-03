import { db } from "@/lib/db";
import { loadRows, runModel } from "@/lib/evalTriage";
import { handle } from "../../_util";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Runs the triage model over a slice of a labelled set (paced for the free tier) and returns compact predictions.
 * Model outputs are cached in the database, so a slice can be re-run for free and the full set read back at the end.
 * The predictions are committed (eval/triage-preds.json) so `npm run eval:triage` re-scores them without a key.
 * Disabled in production.
 */
export const GET = handle(async (req: Request) => {
  if (process.env.VERCEL_ENV === "production") throw new Error("not found");
  const u = new URL(req.url);
  const q = u.searchParams.get("set");
  const set = q === "holdout" || q === "global" ? q : "main";
  const rows = loadRows(set);
  const from = Number(u.searchParams.get("from") ?? 0), to = Number(u.searchParams.get("to") ?? rows.length);
  const pace = Math.min(10000, Number(u.searchParams.get("pace") ?? 4200));
  const t0 = Date.now();
  const preds = await runModel(await db(), rows.slice(from, to), 1, pace);
  return { set, ms: Date.now() - t0, n: preds.length, fallbacks: preds.filter((p) => p.source !== "model").length,
    preds: preds.map((p) => [p.id, p.intent, p.time, Math.round(p.confidence * 100) / 100, p.source === "model" ? 1 : 0, p.error ?? null]) };
});
