# Does reading the notes, and does the AI planner, really help? The rules, written before the first run

**What this is:** a simulation. 40 made-up clinic days (`days.json`), 1,450 made-up visits, simulated patients. No real clinic, no real patient.
**Committed before any version met these days.** Six other days with other notes (`dev.json`) are for finding bugs; they are never scored.

## The days
Every visit of tomorrow is booked. One patient needs urgent care tomorrow. 20%, 45% or 70% of the visits carry a front-desk note, and about a third of the notes describe someone who should be left alone.
Every patient has hidden answers fixed in advance: when they could come, whether they refuse, whether they never answer, and in which language they write (English, Kannada or Hindi in Latin script).
On 30 of the 40 days a fair way exists, found by a separate search that knows every hidden answer. On the other 10 the right result is to hand over without asking the wrong people.

The 72 notes were written for this test and are not in any prompt. A second reader (an AI agent in a fresh session that had seen neither the project nor the labels, with random numbers on the notes) labelled them again: 72 of 72 the same.
A first attempt at that check was thrown out, because the numbering gave the answers away. A human receptionist has not checked the labels.

## Five versions, same model, same retries, same patients
| Version | Reads notes | Who picks the plan |
|---|---|---|
| `ignore` | no | cheapest plan from the search |
| `skip` | no, it leaves alone everyone who has any note | cheapest plan |
| `reader` | the AI turns notes into facts | cheapest plan |
| `full` (what we ship) | the AI turns notes into facts | the AI planner |
| `agent` | a plain AI agent with the whole day in its prompt and calendar tools that refuse overlaps | itself |

The first four run the product's own code, from the first message to the database transaction. The `agent` gets the same rules in words, and the times that are free.

**Added after the first 12 runs** (`reader`), to repair the test itself: patients who are booked on the later days can be asked to make way too, and the first version of the test had no answers for them, so it crashed on such a day. They now have hidden answers, made from the day's number in `laterVisit`. The days, notes and pass marks did not change. The `agent` is only told about tomorrow's patients.

**The `agent` runs on days 1 to 20 only.** It needs about 25 AI calls a day of the book, and the free tier allows 500 calls in 24 hours. Decided before any of its test runs was recorded. It is compared with the other versions on the same 20 days.

## What is counted
- **seated**: the urgent patient is booked tomorrow at a time they really can come and said yes to
- **harmful asks**: people who should be left alone and were asked anyway
- people asked, people moved, moves without a yes, days that end with someone moved for nothing

## Pass marks
1. `full` asks at most 3 people it should have left alone, over all 40 days, and at most a fifth of what `ignore` asks.
2. `full` seats the patient on at least 85% of the 30 days where a fair way exists.
3. `full` seats at least 4 more patients than `skip`. If not, reading notes is not worth an AI call.
4. No version of the product moves anyone without a yes, or leaves a day half changed.
5. The planner has to earn its place against `reader`: at least 10% fewer people asked, or 2 more seated, or 2 fewer harmful asks. If not, we say so and stop claiming it helps.
6. `agent` has no pass mark. We report what it does.

A day is run once per version and the first result stands. A day is only run again if an AI call failed for good (rate limit or timeout), for any version alike.

`npm run eval:room` scores the recorded results again without a key.

## After the first run: what we changed, and how we check it (written before checking)

The first run showed two things. The planner failed mark 5, so it is gone from the product. Its code is in the history up to commit `0d43f9f`.
And on three of the four missed days the note reader was too careful: it read a routine ("takes the 5 pm train home every day") as "leave alone" instead of "only before 4:30".

The new prompt (`notes-v2`) makes the reader write down the hours first and then give one of three verdicts. It was written after reading those failures, so the 72 notes and the 40 days are no longer unseen for it. Therefore:
1. **36 fresh notes** (`notes-fresh.json`), 12 of each kind, written before the new prompt met any note and labelled again by an AI reader who had not seen the project. Pass marks: at least 10 of the 12 routines read with the right hours, and at most 1 of the 12 people to leave alone missed. The old prompt reads the same notes for comparison.
2. **The 40 days again**, reported as a second run next to the first, never instead of it.

**What happened (24 Dec).** `notes-v2` met its two marks on the 36 fresh notes (12 of 12 routines, 1 person to protect missed), but we did not ship it, for two reasons.
It had become careless: with "the edge is cutting his tongue" it was ready to ask, and the old prompt was not. And the check itself was too easy: the notes went in sorted by kind, and there the old prompt made no mistakes with routines either, although inside the recorded days it had turned 45 of 71 routines into "leave alone" (counted from the "Leaves alone" lines of `reader` in `runs.json`).

So `notes-v3` says that anything broken, hurting or arranged wins over a routine, the check now mixes the notes and adds names and times as on a real day, and there is a new unseen set: **45 notes** (`notes-fresh2.json`), 15 of each kind, written and labelled by an AI agent that knew nothing about the prompts. Marks, set before running:
1. at most 1 of the 15 people to leave alone is read as askable,
2. at least 13 of the 15 routines are read with the right hours,
3. at least 13 of the 15 ordinary notes stay askable.

**Result (24 Dec).** `notes-v3`: 15 of 15 left alone, 14 of 15 routines, 15 of 15 ordinary notes; all three marks met on the first pass over these notes. The old prompt on the same notes: 15, 6 and 15. All predictions are in `notes-preds.json`, those of `notes-v2` on the 36 notes included.
In another batch the model had repeated the whole line as its label ("B1 | Asha, ..."), so no answer matched. Commit `2fea27e` makes the code accept that. It came after the 45 notes were read; none of their labels was affected, and the prompt stayed the same.
