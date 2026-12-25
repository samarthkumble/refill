## Inspiration

It is Sunday evening and Arjun's tooth hurts too much to sleep. He writes to his dentist and already knows the answer: sorry, tomorrow is full.

But look at tomorrow. Kavya is booked for a cleaning at 12:30, and she works in the building next door. Another day may suit her just as well. Nobody asks her, because on Sunday evening there is nobody to do it.

I work with two small dental clinics through another project. One person answers the phone, runs the desk and knows everybody. A calendar can say who *could* move. That person also knows who *should not* be asked. I wanted software that respects that difference.

## What it does

1. **A patient in pain writes in.** English, Kannada, Hindi, or a mix.
2. **An emergency slot comes first.** If the clinic keeps one and it is free, nobody has to move. If not, Refill makes room:
3. **AI reads the front desk's notes.** Geetha comes two hours by bus and her son took leave for it, so she is left alone. Kavya works next door, so she can be asked. The front desk can overrule the AI with one tap.
4. **Code finds the smallest change** that frees enough time, and asks each person. If Kavya answers "can I come after 6 instead?", it plans again.
5. **Everybody says yes, the patient in pain included.** Then the dentist approves.
6. **Everything moves at once,** or nothing does.

It also fills cancelled slots from the waitlist, where the first yes wins.

**Try it:** open the live link and press *Try it on a full clinic*. No sign-in. You play the patients and the dentist, on your own made-up clinic. It takes about two minutes. Answer as Kavya with "only after 6" and watch it plan again. Then start again and answer as Arjun "I can only come after 5": no fair way is left, and the front desk has to decide.

## How I built it

**AI reads. Code decides. People say yes.**

| Step | Who does it | What holds it back |
|---|---|---|
| Read notes and replies | AI (Gemini 3.5 Flash-Lite) | A note it cannot read protects that patient |
| Find who could move | Code | At most 3 people, 2 hours' notice, a dentist who does that treatment |
| Ask | Code | Fixed messages. Nobody is told who is ill |
| Approve | The dentist | Possible only when everyone has said yes |
| Move everybody | Code | One database transaction, all rules checked again |

Next.js, TypeScript and Postgres. Every step is a job in a Postgres queue, written in the same transaction as the change. Two exclusion constraints refuse a double booking whatever the code does. "I cannot swallow" is never treated as a scheduling question: code looks for danger words in every message, and the patient is told to go to a hospital.

## Does reading the notes matter?

I made 40 full clinic days with patients whose answers were fixed and hidden. The days, the scoring script and the pass marks were committed before the first run. On 30 of the days a fair way exists.

| Version | Patients who got a slot | People asked who should have been left alone |
|---|---|---|
| Ignores the notes | 28 of 30 | **14** |
| Skips everyone who has a note | 22 | 0 |
| Reads the notes (first run) | 27 | 0 |
| **Refill today** (second run, after fixing the note reader) | **28** | **0** |

Nobody was moved without a yes in any of these versions. On 45 new notes, written and labelled by a separate AI, the note reader left all 15 people alone who should be, and got 44 of 45 right. The first version got 36.

**Why not just give an AI agent the calendar?** I tried it on the first 20 days. Same AI model, every note, calendar tools, and a clear rule: move nobody without a yes.

| Days 1 to 20, a fair way exists on 13 | Patients who got a slot | Moved or booked without a yes |
|---|---|---|
| Plain AI agent | 5 | **6** |
| **Refill** | **13** | **0** |

On one day the agent reported "Ashwin is booked". It had never booked him. On another it moved a patient 15 minutes earlier without asking her, although her note says she is between two rounds of chemotherapy. It is one run with one small model and untuned instructions, and a larger one may do better. Refill's note reader had been fixed after a first run on these days; before that, Refill found 12. That is why in Refill the AI only reads, and code and people decide.

When 50 approvals of the same plan arrive at the same moment, one moves everybody and 49 do nothing. When 200 people say yes to one cancelled slot, one is booked.

## Three dentists changed it

I messaged dental clinics, and three dentists answered a short survey.

**One keeps two fixed slots a day for patients with severe pain or swelling who call.** Refill went straight to moving people. Now it uses such a slot first.

**Two were given the same five patients and asked who may be moved. They agreed on only one of the five.** Refill would ask the patient who works next door; one of them would not. So a note has no single right answer, and "should have been left alone" in my table means by my labels. That is why the front desk can now correct the AI: *Don't ask* takes a question back, *Fine to ask* opens a person up, and Refill remembers it for that visit. When the notes leave no way at all, it names whom the smallest change would ask, shows the note, and lets the front desk decide.

## Challenges I ran into

**AI made one step worse, so I took it out.** In an earlier version the AI also chose between the plans. It sounded clever. It got 26 patients a slot, and a simple cost rule got 27. It missed the pass mark I had written down before the test, so it is gone.

**My first design forgot the patient.** It asked everybody except Arjun, because I assumed any time would suit someone in pain. A reviewer booked him for a time he had never seen. Now he is asked too, and one missing yes, his included, stops everything.

**The note reader was too careful.** It read "takes the 5 pm train home every day" as "never ask" instead of "ask, but only before 4:30".

## What I'm proud of

When the AI fails, the clinic does not get reckless. There is a switch in the demo that breaks 9 out of 10 AI calls. Every note it could not read protects its patient, only a plain yes counts, and Arjun can still get his hour.

## What I learned

The best use of AI here was small. It reads messy human sentences, which code cannot do. Everything that can be checked is better left to code, and everything that matters to a person is better left to that person.

## What's next

One real front desk. The clinic, the patients and WhatsApp are simulated here, and I wrote the test days myself. Three dentists answered a short survey; none has used it yet. Before real use it also needs a settings page for emergency slots, a login for the dentist, patients' consent for sending notes to an AI model, and a native speaker to check the Kannada and Hindi messages.

**Business model:** a monthly fee per clinic, priced below what one recovered root canal brings in.

## Credits

Third-party parts: Google Gemini (AI model, and the voices in the video), Vercel AI SDK, Neon Postgres, the Anek typeface by Ek Type. Written with help from Claude (Anthropic); early design directions came from a ChatGPT session.
