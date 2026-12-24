import { readFileSync } from "node:fs";
import { join } from "node:path";
import { db } from "@/lib/db";
import type { Day } from "@/lib/evalDays";
import { mixed, ofDay, readRows } from "@/lib/evalNotes";
import { handle } from "../../_util";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** ?which=old|new&bank=notes|notes-fresh|notes-fresh2 reads a labelled set; ?bank=days&from=1&to=10 reads the notes of the test days, day by day. Disabled in production. */
export const GET = handle(async (req: Request) => {
  if (process.env.VERCEL_ENV === "production") throw new Error("not found");
  const q = new URL(req.url).searchParams, which = q.get("which") === "old" ? "old" : "new", d = await db();
  const read = (n: string) => JSON.parse(readFileSync(join(process.cwd(), "eval", "room", `${n}.json`), "utf8"));
  const bank = ["notes", "notes-fresh", "notes-fresh2", "days"].find((b) => b === q.get("bank")) ?? "notes";
  if (bank !== "days") { const r = await readRows(d, mixed(read(bank)), which); return { bank, which, failed: r.failed, odd: r.odd, preds: r.preds.map((p) => [p.id, p.got, p.from, p.to]) }; }
  const out = [];
  for (const day of (read("days") as Day[]).slice(Number(q.get("from") ?? 1) - 1, Number(q.get("to") ?? 10))) { const r = await readRows(d, ofDay(day), which); out.push({ day: day.id, failed: r.failed, preds: r.preds.map((p) => [p.id, p.got, p.from, p.to]) }); }
  return { bank, which, days: out };
});
