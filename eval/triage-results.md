# Triage evaluation

Two hand-labelled sets of patient WhatsApp messages in English, Kannada, Hindi and Latin-script mixes (Kanglish, Hinglish):
- **main** (150, `eval/triage.jsonl`): committed before the first model run; used to find mistakes and change the prompt.
- **held-out** (59, `eval/triage-holdout.jsonl`): committed before the first model run and never looked at while changing the prompt. This is the honest number.

"Right action" is what Refill would actually do: act on a confident accept, decline, cancel, confirm or counter, and otherwise hand off to the front desk.
A **wrong action** changes a booking or offer incorrectly. A **needless handoff** is safe but costs the receptionist a minute.

## Held-out set (59 messages)

| | Intent right | Right action | Wrong actions | Needless handoffs | Counter time exact |
|---|---|---|---|---|---|
| Keyword baseline | 32/59 (54%) | 42/59 (71%) | 1 | 16 | 2/8 (25%) |

## Main set (150 messages)

| | Intent right | Right action | Wrong actions | Needless handoffs | Counter time exact |
|---|---|---|---|---|---|
| Keyword baseline | 100/150 (67%) | 116/150 (77%) | 5 | 29 | 8/20 (40%) |
