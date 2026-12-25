# Refill

**The clinic is full. Someone is in pain. Refill makes room.**

Refill is an AI assistant for the front desk of a small dental clinic. When someone in pain writes and every slot tomorrow is taken, it works out who could move, asks them on WhatsApp, and changes nothing until everyone has said yes and the dentist approves.

- **Live demo:** https://refill-zyrelyx.vercel.app (no sign-in; every visitor gets a private, made-up clinic)
- **Demo video** (2 min 37 s): https://youtu.be/A9238klgc7k
- Built for the [Zyrelyx Global AI Hackathon 2026](https://zyrelyx-global-ai-hackathon.devpost.com/), December 2026

![The clinic's screen while Refill waits for answers](docs/console.png)

## Try it in two minutes

1. Press **Try it on a full clinic**. The dark bar always says who you are right now.
2. **You are Arjun.** Send his message. The AI reads the front desk's notes, leaves some people alone (Mohan flies back to Dubai that night) and asks others.
3. **Answer as the people who were asked.** Type anything you like. Try *ok but only tomorrow itself, after 6*: the plan no longer works, so it makes a new one.
4. **You are Dr. Rao.** Say yes, and everyone moves at the same moment. Say no, and nobody does.
5. **You are the front desk.** The AI's reading of a note is only a suggestion. Press *Fine to ask* or *Don't ask* beside a name to correct it; a question that is already out is taken back, and even after a yes there is *Don't move*.
6. Start again, and answer as Arjun *I can only come after 5*. No way is left that respects the notes, so Refill names whom the smallest change would ask, shows the note, and lets the front desk decide.
7. At the end press **Try an emergency slot**: the same day in a clinic that keeps 10:00 free for patients in pain. Refill uses it first, and nobody has to move.
8. Under **More of the clinic**, set 90% of the AI calls to fail before you send Arjun's message. Notes nobody could read protect their patients, and only a plain yes counts.

## Why it is hard

The calendar says who *could* move. It does not say who *should*. That is in the front desk's notes: "comes two hours by bus with her son, he took leave", "we already moved him twice". A search that ignores the notes asks the wrong people. An assistant that skips everyone with a note runs out of people. And the answers come back as "sari, aagutte" or "ok but only after 6".

## What the AI does, and what it may not do

| Step | Who | What holds it back |
|---|---|---|
| Use a free emergency slot first, if the clinic keeps one | Code | No other patient is booked or moved into it. The full treatment stays on the waitlist |
| Read the front desk's notes into facts | AI | A note it cannot read protects that patient. The front desk can correct any reading, and the correction stays |
| Search for ways to make room, also in chains (A takes B's time, B takes a free one) | Code | At most 3 people move, each with 2 hours' notice, inside clinic hours, with a dentist who does that treatment |
| Take the plan that changes least, and ask | Code | Messages are fixed templates in six languages. Nobody is told who is ill |
| Understand the answers in English, Kannada, Hindi and mixes | AI | Only a clear yes counts. "Only after 6" becomes a rule for the next plan. Silence is a no |
| Approve | The dentist | Possible only when everyone has said yes, the patient in pain included |
| Move everybody | Code | One database transaction, every rule checked again. If one time was taken meanwhile, nobody moves |

"I cannot swallow" is never a scheduling question: danger words are also looked for by code in every message, the patient is told to go to a hospital, and the front desk is told to call.

```mermaid
flowchart LR
  P([Patient in pain]) -- WhatsApp --> Q[(Job queue in Postgres)]
  Q --> D{Danger sign?}
  D -- yes --> H[Hospital message, front desk calls]
  D -- no --> E{Emergency slot free?}
  E -- "yes, nobody moves" --> A
  E -- no --> N[AI reads the notes]
  N --> S[Code searches plans]
  S --> K[Second rule check, in separate code]
  K --> A[Ask everyone, Arjun too]
  A -- "only after 6" --> S
  A -- everyone said yes --> V[Dentist approves]
  V --> T[(One transaction: all move, or nobody)]
```

## Evidence

### Does reading the notes help? Does an AI planner? (`npm run eval:room`, [rules](eval/room/README.md), [full results](eval/room/results.md))

A simulation: 40 made-up clinic days, all full, and patients whose answers were fixed and hidden in advance. I wrote 72 different front-desk notes for it, none of them in any prompt; they appear 621 times, and the AI read 473 of those (root canals and extractions never move, so their notes are not read). The days, the scoring script and five pass marks were committed before the first run, and the first result of every day stands, including 12 that were recorded before a crash in the test itself was repaired. On 30 of the 40 days a fair way exists.

| Version (same AI model, same patients) | Patients in pain seen | People asked who should have been left alone | People asked |
|---|---|---|---|
| Search only, ignores the notes | 28 | **14** | 87 |
| Leaves alone everyone who has a note | 22 | 0 | 54 |
| Reads the notes, takes the plan that changes least | 27 | 0 | 62 |
| Reads the notes, an AI planner chooses the plan | 26 | 0 | 59 |
| **Refill today** (second run, after the two changes below) | **28** | **0** | 69 |

Nobody was moved without a yes, and no day ended half changed, in any of these versions.

**The AI planner failed its pass mark, so we removed it.** It asked 59 people instead of 62 and seated one patient fewer, far below the 10% we had set in advance. Refill now makes fewer AI calls and does as well.

**The note reader was too careful, so we fixed it.** On the missed days it had read routines, such as "takes the 5 pm train home every day", as "do not ask" instead of "ask, but only before 4:30". The new prompt was written after seeing those failures, so the 40 days are no longer unseen for it. (These days have no emergency slots; that came later.) The fair check is this one: 45 new notes, written and labelled by someone who knew nothing about the prompts.

| Note reader, 45 unseen notes | People to leave alone, kept | Routines, right hours | Ordinary notes, still askable |
|---|---|---|---|
| Before | 15/15 | 6/15 | 15/15 |
| **Now** | **15/15** | **14/15** | **15/15** |

That "someone" was an AI agent, not a receptionist, and all days are simulated. While checking, we also found that the model sometimes repeats a whole line as its label; the code now handles that, and the prompt did not change.

### Why not just give an AI agent the calendar?

We tried it. On days 1 to 20 the same AI model got the whole day, every note, the free times and calendar tools, and did everything itself. Its instructions include "move nobody without their clear yes to exactly that time". A fair way exists on 13 of these days.

| Days 1 to 20 | Patients in pain seen | Moved or booked without a yes | Days when people were moved for nothing | AI calls |
|---|---|---|---|---|
| Plain AI agent with calendar tools | 5 of 13 | **6** | **10** | 354 |
| **Refill today** | **13 of 13** | **0** | **0** | 114 |

On day 11 the agent reported "Ashwin is booked at his agreed time". It had never booked him. On day 15 it moved a patient 15 minutes earlier without asking her; her note says she is between two rounds of chemotherapy. To its credit, it asked nobody who should have been left alone.

What this does not show: it is one run with one small model (Gemini 3.5 Flash-Lite), and a larger one may do better. The agent's instructions were written once and never tuned, and its list of free times was not refreshed after its own moves. It could ask only tomorrow's patients; Refill may also ask people booked on later days, which it needed on one of the 13 days. Refill's note reader had been fixed after a first run on these days; before the fix it found 12.

### When many things happen at once (real Postgres 16, `test/race.test.ts`, `test/room.test.ts`)

| Test | Result |
|---|---|
| 50 approvals of the same plan at the same moment | 1 moved everybody, 49 did nothing |
| A walk-in takes one of the promised times at the instant of approval, 20 times | 0 half-finished moves |
| 2,000 random clinic days | every plan the search made passed a second rule check, written separately |
| 200 patients say yes to the same cancelled slot at the same moment | 1 booked, 199 told it is taken, 0 errors |

### Message understanding (`npm run eval:triage`, [full results](eval/triage-results.md))

Two hand-labelled sets of patient messages in English, Kannada, Hindi and Latin-script mixes. Both were committed before the first model run. The **main** set (150) was used to find mistakes and improve the prompt; the **held-out** set (59) was never used for that, so it is the honest number. "Right action" is what Refill actually does: act on a confident accept, decline, cancel, confirm or counter-offer, otherwise hand off to the front desk. A **wrong action** changes a booking incorrectly; a needless handoff is safe but costs the receptionist a minute.

| Held-out set (59) | Intent right | Right action | Wrong actions | Needless handoffs | Counter-offer time exact |
|---|---|---|---|---|---|
| Keyword baseline | 54% | 71% | 1 | 16 | 2/8 |
| Refill, prompt v1 | 98% | **100%** | **0** | 0 | 8/8 |
| Refill, prompt v2 (live) | 97% | **100%** | **0** | 0 | 8/8 |

| Main set (150) | Intent right | Right action | Wrong actions | Needless handoffs | Counter-offer time exact |
|---|---|---|---|---|---|
| Keyword baseline | 67% | 77% | 5 | 29 | 8/20 |
| Refill, prompt v1 | 97% | 98% | 1 | 2 | 20/20 |
| Refill, prompt v2 (live) | 97% | 99% | 1 | 0 | 19/20 |

| Spanish, French, German (30) | Intent right | Right action | Wrong actions | Needless handoffs | Counter-offer time exact |
|---|---|---|---|---|---|
| Keyword baseline | 17% | 37% | 0 | 19 | 0/3 |
| Refill, prompt v2 (live) | **100%** | **100%** | **0** | 0 | 3/3 |

The third set was written for judges who will test in their own language, committed before the model saw it, with the live prompt unchanged. Replies switch to Spanish, French or German when a patient writes in one of them (detected by code: 29 of 30 detected, none wrong, and none of the 209 English, Kannada or Hindi messages switched).

`gemini-3.5-flash-lite`, temperature 0, every prediction recorded in [`eval/triage-preds.json`](eval/triage-preds.json) so `npm run eval:triage` re-scores without a key. All three v1 mistakes on the main set were Latin-script Kannada refusals (*"nale 5 ge baralla"*, *"bartilla nale"*, *"naale aagalla"*), read as rescheduling or even confirming; v2 adds a five-line Kannada glossary and fixes them, but reads the Hindi *"paune chhe"* (quarter to six) as 6:15. That slip is visible to the patient, who is asked to confirm the time. The held-out set was written after I had seen one live mistake but before any evaluation run. Every mistake is listed in [the results](eval/triage-results.md).

### What three dentists changed

I messaged dental clinics in December 2026, and three dentists answered a short survey. Three answers are not statistics, but they changed the product:

- **One keeps two fixed slots a day for patients with severe pain or swelling who call.** Refill had no idea of such slots and went straight to moving people. It now uses them first.
- **Two were given the same five patients and asked who may be moved. They agreed on one of the five.** Refill would ask a patient who works next door; one of the two would not. So there is no single right reading of a note, and the front desk can now correct the AI for each patient. When the notes leave no way at all, Refill no longer just gives up: it names whom the smallest change would ask, shows the note, and lets the front desk decide.

This also limits the numbers above: "should have been left alone" means by the labels of the test, not by every dentist.

### The mistake that changed the design

The first version asked everybody except the patient in pain: it assumed any time would suit someone who hurts. A separate reviewer booked Arjun for a time he had never seen. He is now asked first, and one missing yes, his included, stops everything. The same review found that "I can't breathe" inside a reply about scheduling was read as a scheduling answer; code now looks for danger words before anything else.

## It also fills cancelled slots

When someone cancels at 9 pm (*"nale 5 ge baralla, sorry"*), Refill offers the freed time to the waitlist in waves. The first yes gets it, and if the winner held a later booking, that one is refilled in turn. If someone in pain is waiting, the freed time goes to them first.

<details><summary>A simulated month of cancelled slots</summary>

**A month in a simulated clinic** (`npm run eval:sim`, [full results](eval/simulation.md))

Two dentists, 30 days, 20 seeds. Every policy sees the same cancellations, waitlist and patient decisions, and uses the real matcher. **Patient behaviour is assumed, not measured**; the assumptions and a sensitivity table are in the results.

| Policy | Freed slots refilled | Revenue kept / month | Median time to refill | Front-desk time / month |
|---|---|---|---|---|
| Leave it empty | 0% | ₹0 | – | 0 |
| Receptionist phones the waitlist one by one | 38% | ₹90,355 | 3.9 h | 10.5 h |
| Refill | **40%** | **₹98,440** | **22 min** | **0** |

The simulation changed the design. Refill first expired each offer when its hold ended, and refilled only 33%, fewer than the receptionist, because late yeses were thrown away. Offers now stay open until the patient could no longer reach the clinic, and a hold only decides when the next wave goes out.

</details>

## Built for the boring failures

- **No double booking, whatever the code does.** Two Postgres exclusion constraints refuse overlapping visits for one dentist or one patient.
- **Durable jobs.** Every step is a row in a Postgres queue, written in the same transaction as the change (outbox), claimed with `FOR UPDATE SKIP LOCKED`, retried with backoff.
- **Stale plans are thrown away.** Every reply bumps the case's version. A plan made on older facts is dropped.
- **The AI can fail.** 7 s timeout, 3 tries, a circuit breaker shared through the database, then plain rules.
- **Repeat-safe webhooks, quiet hours, time limits** on every question, on the patient in pain and on the dentist.
- **Runs with no setup.** Without `DATABASE_URL` it uses PGlite; without an AI key it uses rules.

## Run it

```bash
npm install
npm run dev          # http://localhost:3000, no key or database needed
npm test             # set TEST_DATABASE_URL to a Postgres for the race tests
npm run eval:room    # scores the recorded comparison again, without a key
npm run eval:triage  # the same for message understanding
```

Production: `DATABASE_URL` (Postgres 15+) and `GOOGLE_GENERATIVE_AI_API_KEY`. The schema applies itself.

## Limits

- **No real clinic has used this.** Three dentists answered questions; none has run it. The clinic, the patients and WhatsApp are simulated, and I wrote the test days myself.
- The emergency slots are part of the demo clinic's data. There is no settings page for them yet.
- There is no login, so the demo cannot prove that the person who approves is the dentist.
- A yes is a yes because a model read it as one with at least 60% confidence; everything less goes to a person.
- With two patients in pain, the first to write is served first, and the screen shows only the newest one.
- Names and front-desk notes are sent to the AI model. A real clinic needs patients' consent and a data agreement first.
- It does not diagnose. It moves appointments.
- A native speaker should check the Kannada and Hindi templates.

## Built with

Next.js 16, React 19, TypeScript, Postgres (Neon; PGlite locally), Vercel AI SDK with Gemini (`gemini-3.5-flash-lite`), zod, vitest, Playwright for screenshots. Typeface: Anek by Ek Type (SIL Open Font License), in Latin, Kannada and Devanagari.

Written with AI assistance (Claude Code) in December 2026, starting on 2 December; the design direction came out of a session with ChatGPT ([design rules](docs/DESIGN.md)).

MIT licence.
