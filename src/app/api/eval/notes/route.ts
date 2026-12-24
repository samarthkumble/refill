import { readFileSync } from "node:fs";
import { join } from "node:path";
import { db } from "@/lib/db";
import { readBank } from "@/lib/evalNotes";
import { handle } from "../../_util";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** ?which=old|new&bank=notes|notes-fresh reads every note of a labelled set. Disabled in production. */
export const GET = handle(async (req: Request) => {
  if (process.env.VERCEL_ENV === "production") throw new Error("not found");
  const q = new URL(req.url).searchParams, bank = q.get("bank") === "notes-fresh" ? "notes-fresh" : "notes", which = q.get("which") === "old" ? "old" : "new";
  return { bank, which, ...(await readBank(await db(), JSON.parse(readFileSync(join(process.cwd(), "eval", "room", `${bank}.json`), "utf8")), which)) };
});
