import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { detectLang } from "../src/lib/lang";

const rows = (f: string) => readFileSync(`eval/${f}`, "utf8").trim().split("\n").map((l) => JSON.parse(l) as { text: string; lang: string });

describe("reply-language detection", () => {
  it("never switches an English, Kannada or Hindi message to Spanish, French or German", () => {
    for (const r of [...rows("triage.jsonl"), ...rows("triage-holdout.jsonl")]) {
      const d = detectLang(r.text);
      expect(["es", "fr", "de"], `"${r.text}" -> ${d}`).not.toContain(d);
    }
  });

  it("detects Spanish, French and German when the message has two or more clear words", () => {
    const g = rows("triage-global.jsonl");
    const multi = g.filter((r) => r.text.trim().split(/\s+/).length >= 2);
    const right = multi.filter((r) => detectLang(r.text) === r.lang).length;
    const wrong = multi.filter((r) => { const d = detectLang(r.text); return d && d !== r.lang; });
    expect(wrong, JSON.stringify(wrong)).toHaveLength(0); // never the wrong language
    expect(right / multi.length).toBeGreaterThanOrEqual(0.8); // unsure is fine: replies stay in the profile language
  });
});
