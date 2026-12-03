# Triage evaluation

Two hand-labelled sets of patient WhatsApp messages in English, Kannada, Hindi and Latin-script mixes (Kanglish, Hinglish):
- **main** (150, `eval/triage.jsonl`): committed before the first model run; used to find mistakes and change the prompt.
- **held-out** (59, `eval/triage-holdout.jsonl`): committed before the first model run and never looked at while changing the prompt. This is the honest number.

"Right action" is what Refill would actually do: act on a confident accept, decline, cancel, confirm or counter, and otherwise hand off to the front desk.
A **wrong action** changes a booking or offer incorrectly. A **needless handoff** is safe but costs the receptionist a minute.

Model: `gemini-3.5-flash-lite`, temperature 0. Rows the model could not answer (rate limits) are scored with the rules fallback and counted below.

## Held-out set (59 messages)

| | Intent right | Right action | Wrong actions | Needless handoffs | Counter time exact |
|---|---|---|---|---|---|
| Keyword baseline | 32/59 (54%) | 42/59 (71%) | 1 | 16 | 2/8 (25%) |
| Refill, prompt v1 | 58/59 (98%) | 59/59 (100%) | 0 | 0 | 8/8 (100%) |
| Refill, prompt v2 | 57/59 (97%) | 59/59 (100%) | 0 | 0 | 8/8 (100%) |

By language (intent right), prompt v2: en 28/30 (93%), hi 13/13 (100%), kn 15/15 (100%), other 1/1 (100%)

Every mistake, prompt v2:

None.

## Main set (150 messages)

| | Intent right | Right action | Wrong actions | Needless handoffs | Counter time exact |
|---|---|---|---|---|---|
| Keyword baseline | 100/150 (67%) | 116/150 (77%) | 5 | 29 | 8/20 (40%) |
| Refill, prompt v1 | 145/150 (97%) | 147/150 (98%) | 1 | 2 | 20/20 (100%) |
| Refill, prompt v2 | 146/150 (97%) | 149/150 (99%) | 1 | 0 | 19/20 (95%) |

By language (intent right), prompt v2: en 81/83 (98%), hi 32/32 (100%), kn 31/33 (94%), other 2/2 (100%)

Every mistake, prompt v2:

- #67 "paune chhe baje?": expected **counter 17:45**, got counter 18:15 (counter 18:15, 90%)

## Spanish, French and German (written for global judges; never used for tuning) (30 messages)

| | Intent right | Right action | Wrong actions | Needless handoffs | Counter time exact |
|---|---|---|---|---|---|
| Keyword baseline | 5/30 (17%) | 11/30 (37%) | 0 | 19 | 0/3 (0%) |
| Refill, prompt v2 | 30/30 (100%) | 30/30 (100%) | 0 | 0 | 3/3 (100%) |

By language (intent right), prompt v2: es 10/10 (100%), fr 10/10 (100%), de 10/10 (100%)

Every mistake, prompt v2:

None.
