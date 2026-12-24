/** npm run eval:days — writes the made-up clinic days used by the comparison (eval/room/days.json, eval/room/dev.json). */
import { readFileSync, writeFileSync } from "node:fs";
import { makeDays, type NoteItem } from "../src/lib/evalDays";
const read = (f: string): NoteItem[] => JSON.parse(readFileSync(f, "utf8"));
const show = (n: string, d: ReturnType<typeof makeDays>) => {
  writeFileSync(`eval/room/${n}.json`, "[\n" + d.map((x) => JSON.stringify(x)).join(",\n") + "\n]\n");
  const v = d.flatMap((x) => x.visits);
  console.log(n, d.length, "days,", v.length, "visits,", v.filter((x) => x.note).length, "notes,", v.filter((x) => x.truth.leave).length, "to leave alone; a fair way exists on", d.filter((x) => x.possible !== null).length, "days, moves", JSON.stringify(d.map((x) => x.possible)));
};
show("days", makeDays(read("eval/room/notes.json"), 40, 20261224));
show("dev", makeDays(read("eval/room/dev-notes.json"), 6, 77));
