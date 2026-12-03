# Refill

**When a patient cancels at 9 pm, the chair is refilled before the clinic opens.**

Refill is a crew of agents for small dental clinics in India. A patient texts *"nale 5 ge baralla, sorry"* (Kannada: "can't come tomorrow at 5"). Refill frees the slot, offers it on WhatsApp to the waitlisted patients it fits best, and books the first one who says yes. If the winner was holding a later booking, that slot is refilled in turn. Two patients saying yes at the same moment can never both get the chair: Postgres refuses the second booking.

- **Live demo:** https://refill-zyrelyx.vercel.app (each visitor gets a private, fictional clinic and plays the patients)
- **Demo video (2.5 min):** https://youtu.be/zlw8-bzTIlg
- Built for the [Zyrelyx Global AI Hackathon 2026](https://zyrelyx-global-ai-hackathon.devpost.com/), 1 to 7 December 2026.

![Clinic console](docs/console.png)

## Try it in two minutes

1. Open the [live demo](https://refill-zyrelyx.vercel.app) and click **Open the live demo**. You get a private, fictional clinic; nothing to sign in to.
2. On **Priya**'s phone, tap *nale 5 ge baralla, sorry*. Her 5 pm slot is freed and offered to Rahul and Meena; the Agent trace shows each step.
3. As **Rahul** and then **Meena**, tap the yes chip quickly. One gets the chair, the other is told it's taken, and Rahul's later booking is offered on in turn.
4. Try *can I come at 5:15 pm instead?*, or hover Suresh's 11:30 booking and click **Free slot**: Lucía gets the offer in Spanish. Write to any patient in Spanish, French or German and the replies switch to that language.
5. Under **Break the AI**, pick **90%** and repeat on a fresh demo: the agents fall back to rules, the queue retries, and nothing is double-booked.

## Why

- In a study of 2,294 children booked at an Indian dental department, **38.6% missed their appointment** ([Tandon et al., JCDR 2016](https://doaj.org/article/9361cb4c63ba4fbe8fe6c4073cc24e50)). Cancellations come on top of that.
- A small clinic has one person on the phone, the desk and the waitlist. A slot freed at night or in a busy hour is rarely re-offered in time.
- Patients already reply on WhatsApp, in English, Kannada, Hindi and mixes of them written in Latin script. Business-initiated WhatsApp messages must be pre-approved, non-promotional templates about the user's own service ([Meta](https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/template-categorization)), so the model must not write what patients receive.

## How it works

```mermaid
flowchart LR
  P([Patient on WhatsApp]) -- message --> W[Webhook<br/>dedupe by message id]
  W --> Q[(Job queue<br/>Postgres, SKIP LOCKED)]
  Q --> T[Triage agent<br/>Gemini, structured output]
  T -- model down or unsure --> R[Keyword rules<br/>and front-desk handoff]
  T --> S{Supervisor<br/>state machine}
  S -- cancel --> O[Opening]
  O --> M[Matcher<br/>deterministic, reasons for every score]
  M --> X[Outreach<br/>waves of fixed templates]
  X --> P
  S -- "can I come at 5:30?" --> N[Negotiator<br/>checks the real chair]
  S -- yes --> C[Claim<br/>row lock + exclusion constraints]
  C -- winner held a later slot --> O
  Q -. timers: next wave, close .-> S
  I[Front-desk note] --> IA[Intake agent<br/>note to checked constraints] --> M
```

| Agent | Kind | Does | Never does |
|---|---|---|---|
| **Triage** | model | Reads a reply in its context (what is pending for that patient): accept, decline, counter with a time, cancel, reschedule, confirm, question | Act on its own; a state change needs ≥60% confidence, otherwise the front desk gets it |
| **Intake** | model | Turns "filling, weekday evenings after 6, not Thursdays, Dr. Rao" into time windows, dentist and urgency | Save anything: code validates every field and a person confirms |
| **Matcher** | code | Ranks the waitlist: treatment length, dentist, the hours each patient can come, travel time, urgency, waiting time, no-shows | Use the model: rankings must be explainable and reproducible |
| **Outreach** | code | Sends offers in waves (2 per wave in the demo); a wave widens the offer if no yes arrives in time | Expire earlier offers: the first yes from any wave wins |
| **Negotiator** | code | "5:30 instead?" moves the offer only if the dentist is free for the whole treatment, inside clinic hours, and the patient can still get there | Overlap another booking or another live offer |
| **Supervisor** | code | State machine per slot, claims, cascades, closing the slot, handoffs | |

**The rule throughout: the model reads; code decides.** Times, prices, slot choices and every outgoing message come from code and 14 fixed templates in English, Kannada, Hindi, Spanish, French and German.

## Engineering for the boring failures

- **No double booking, enforced twice.** Claims take a row lock on the opening, so the first yes wins and everyone else is told it's taken. Underneath, two Postgres exclusion constraints (`btree_gist`) refuse any overlapping booking for the same dentist or the same patient, whatever the code does.
- **Durable jobs.** Every step (inbound message, wave, next wave, close, delivery) is a row in a Postgres job queue, written in the same transaction as the state change (a transactional outbox). Workers claim jobs with `FOR UPDATE SKIP LOCKED` and a 60 s lease, so any number of serverless instances can drain the queue, and a crashed worker's job is picked up again. Failures retry with exponential backoff and stop after 5 attempts, visibly.
- **Idempotent webhooks.** Inbound messages are unique on the channel's message id, so a retried webhook is processed once.
- **The model can fail.** Each call has a 7 s timeout and 3 attempts with full-jitter backoff (honouring `Retry-After` on 429). A circuit breaker shared through the database opens after 5 consecutive failures, and then every message is read by the keyword rules until it closes. The console has a switch that injects 50% or 90% model failures so you can watch this live.
- **A yes only answers what the patient had seen.** A reply is matched to the latest offer sent *before* it arrived, so a "yes" typed while a newer offer was in flight can't accept that newer one.
- **Quiet hours.** No offers are sent between configured hours; the wave waits until morning.
- **Schema migrations** are keyed by a hash of `db/schema.sql` and applied under an advisory lock on cold start.
- **Runs with zero setup.** Without `DATABASE_URL` it uses PGlite (Postgres in WebAssembly); without a model key it uses the keyword rules.

## Evidence

### Races (real Postgres 16, `test/race.test.ts`)

| Test | Result |
|---|---|
| 200 patients say yes to the same slot at the same moment | **1 booked**, 199 told it's taken, 0 errors, 0.94 s |
| 200 overlapping raw inserts for one dentist, bypassing the lock | **1 accepted**, 199 refused by the exclusion constraint (under heavy contention Postgres aborts a few as deadlocks instead, which is also a refusal; this is why claims take the row lock first) |

### Load (`npm run eval:load`, real Postgres 16, keyword triage so the model API isn't measured)

100 clinics run the demo's whole story at the same moment (a cancellation, then two patients racing to say yes, then the cascade), drained by 8 workers sharing one queue:

| Jobs | Failed | Throughput | Reply time p50 / p95 | Slots refilled | Double bookings |
|---|---|---|---|---|---|
| 1,153 | 0 | 390 jobs/s | 0.47 s / 0.83 s | 100 of 100 | 0 |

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

### A month in a simulated clinic (`npm run eval:sim`, [full results](eval/simulation.md))

Two dentists, 30 days, 20 seeds. Every policy sees the same cancellations, waitlist and patient decisions, and uses the real matcher. **Patient behaviour is assumed, not measured**; the assumptions and a sensitivity table are in the results.

| Policy | Freed slots refilled | Revenue kept / month | Median time to refill | Front-desk time / month |
|---|---|---|---|---|
| Leave it empty | 0% | ₹0 | – | 0 |
| Receptionist phones the waitlist one by one | 38% | ₹90,355 | 3.9 h | 10.5 h |
| Refill | **40%** | **₹98,440** | **22 min** | **0** |

The simulation changed the design. Refill first expired each offer when its hold ended, and refilled only 33%, fewer than the receptionist, because late yeses were thrown away. Offers now stay open until the patient could no longer reach the clinic, and a hold only decides when the next wave goes out.

### Tests

`npm test`: the full flow on PGlite (cancel, waves, races between replies, cascade, counter-offers, declines, closing, stale yeses, duplicate webhooks, handoffs) and the race tests on Postgres. CI runs both on every push.

## Try it locally

```bash
npm install
npm run dev            # http://localhost:3000, PGlite in memory, keyword rules
npm test               # set TEST_DATABASE_URL to a Postgres to include the race tests
npm run eval:triage    # reproduces the triage numbers from recorded model outputs
npm run eval:sim       # the 30-day simulation (about a minute)
```

Production: set `DATABASE_URL` (any Postgres 15+ with `btree_gist`) and `GOOGLE_GENERATIVE_AI_API_KEY`. The schema applies itself on first boot.

## Limits

- WhatsApp is simulated in the demo. The inbound endpoint has the shape of a webhook, but the WhatsApp Cloud API adapter and template approval are not built.
- The triage set and the simulated clinic were written by me. They show the design works on varied messages and plausible behaviour, not results from a real clinic.
- A patient can hold one open offer at a time; the matcher skips them for other slots until it resolves.
- No authentication on the demo clinics beyond unguessable ids; a real deployment needs clinic logins.
- The Kannada and Hindi templates should be checked by a native speaker per clinic.

## Built with

Next.js 16, React 19, TypeScript, Postgres 16 (Neon in production, PGlite locally), `postgres` driver, Vercel AI SDK with Gemini (`gemini-3.5-flash-lite`), zod, vitest, Playwright for screenshots. Code written with AI assistance (Claude Code); all code, prompts and agent logic were written during the hackathon (1 to 7 Dec 2026).

MIT licence.
