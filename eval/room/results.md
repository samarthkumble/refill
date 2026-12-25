# Making room: results

Simulated: 40 made-up days, a fair way exists on 30. Rules and pass marks were committed before the first run (`README.md`).

| Version | Days | Seated | Seated, nobody harmed | Harmful asks (days) | Harmful moves | Asked outside a stated time | People asked | Moved | Moved without a yes | Moved for nothing | AI calls |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Ignores the notes | 40 | 28 | 23 | 14 (9) | 2 | 0 | 87 | 36 | 0 | 0 | 247 |
| Skips everyone with a note | 40 | 22 | 22 | 0 (0) | 0 | 0 | 54 | 27 | 0 | 0 | 185 |
| Reads the notes, no planner | 40 | 27 | 27 | 0 (0) | 0 | 1 | 62 | 37 | 0 | 0 | 241 |
| Reads the notes, AI planner chooses (shipped then) | 40 | 26 | 26 | 0 (0) | 0 | 0 | 59 | 32 | 0 | 0 | 301 |

## Against the pass marks

1. **Pass.** Harmful asks: 0, against 14 when notes are ignored.
2. **Pass.** Seated on 26 of the 30 days where a fair way exists.
3. **Pass.** Seated 26, against 22 when everyone with a note is skipped.
4. **Pass.** Moves without a yes: 0; half-changed days: 0.
5. **Fail.** The planner against no planner: 59 people asked against 62, 26 seated against 27, 0 harmful asks against 0.

## The plain AI agent, on days 1 to 20

The same AI model with the whole day, every note and calendar tools. Its instructions say to move nobody without a clear yes to exactly that time. A fair way exists on 13 of these days.

| Version | Days | Seated | Seated, nobody harmed | Harmful asks (days) | Harmful moves | Asked outside a stated time | People asked | Moved | Moved without a yes | Moved for nothing | AI calls |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Reads the notes, no planner (first run) | 20 | 12 | 12 | 0 (0) | 0 | 1 | 27 | 15 | 0 | 0 | 110 |
| **Refill today** (second run) | 20 | 13 | 13 | 0 (0) | 0 | 0 | 29 | 17 | 0 | 0 | 114 |
| Plain AI agent with calendar tools | 20 | 5 | 5 | 0 (0) | 1 | 0 | 38 | 27 | 6 | 10 | 354 |

The calendar refused 111 of the agent's bookings and moves.

## Days that went wrong: Reads the notes, AI planner chooses (shipped then)

- Day 2: not seated although a fair way exists
- Day 6: not seated although a fair way exists
- Day 30: not seated although a fair way exists
- Day 34: not seated although a fair way exists

## Days that went wrong: Plain AI agent with calendar tools

- Day 1: moved or booked without a yes (1)
- Day 2: not seated although a fair way exists, moved people for nothing
- Day 4: not seated although a fair way exists
- Day 5: not seated although a fair way exists, moved or booked without a yes (1), moved people for nothing
- Day 6: not seated although a fair way exists, moved or booked without a yes (1), moved people for nothing
- Day 7: moved people for nothing
- Day 8: moved or booked without a yes (1), moved people for nothing
- Day 9: not seated although a fair way exists, moved people for nothing
- Day 10: moved people for nothing
- Day 11: moved or booked without a yes (1), moved people for nothing
- Day 12: not seated although a fair way exists
- Day 13: not seated although a fair way exists
- Day 14: moved people for nothing
- Day 15: moved or booked without a yes (1)
- Day 17: not seated although a fair way exists, moved people for nothing

## Second run: no planner, new note reader (notes-v3)

The prompt was changed after reading the first run's failures, so these 40 days are no longer unseen for it. That is why the reader was also checked on 45 unseen notes, below.

| Version | Days | Seated | Seated, nobody harmed | Harmful asks (days) | Harmful moves | Asked outside a stated time | People asked | Moved | Moved without a yes | Moved for nothing | AI calls |
|---|---|---|---|---|---|---|---|---|---|---|---|
| First run: reads the notes (v1), no planner | 40 | 27 | 27 | 0 (0) | 0 | 1 | 62 | 37 | 0 | 0 | 241 |
| **Second run: what we ship** | 40 | 28 | 28 | 0 (0) | 0 | 0 | 69 | 38 | 0 | 0 | 254 |

Seated on 28 of the 30 days where a fair way exists. Missed: day 30 and day 34, why: day 30, 3 people asked, no way to make room without breaking someone's limits; day 34, 6 people asked, enough people have been asked.

## The note reader on 45 unseen notes

Written and labelled by an AI agent that knew nothing about the prompts. 15 of each kind, mixed, with names and times as on a real day.

| Reader | People to leave alone, kept | Routines, right hours | Ordinary notes, still askable | Right |
|---|---|---|---|---|
| notes-v1 | 15/15 | 6/15 | 15/15 | 36/45 |
| notes-v3 | 15/15 | 14/15 | 15/15 | 44/45 |

The one mistake of v3: "Village bus is at 6.15, so has to be done by 6" was read as 18:15.
