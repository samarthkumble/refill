# Triage evaluation

150 hand-labelled patient messages (`eval/triage.jsonl`, committed before the first model run). Model: `gemini-3.5-flash-lite`, temperature 0.
"Right action" is what Refill would actually do: act on a confident accept/decline/cancel/confirm/counter, otherwise hand off to the front desk.
A **wrong action** changes a booking or offer incorrectly; a **needless handoff** is safe but costs the receptionist a minute.

| | Intent right | Right action | Wrong actions | Needless handoffs | Counter time exact |
|---|---|---|---|---|---|
| Keyword baseline | 100/150 (67%) | 116/150 (77%) | 5 | 29 | 8/20 (40%) |
| Refill (model) | not run yet | | | | |

## By language (intent right)

| Language | Baseline | Refill |
|---|---|---|
| en | 53/83 (64%) | - |
| hi | 23/32 (72%) | - |
| kn | 22/33 (67%) | - |
| other | 2/2 (100%) | - |

## By intent (intent right)

| Intent | Baseline | Refill |
|---|---|---|
| accept | 21/30 (70%) | - |
| decline | 15/20 (75%) | - |
| counter | 8/20 (40%) | - |
| cancel | 21/25 (84%) | - |
| reschedule | 8/15 (53%) | - |
| confirm | 9/12 (75%) | - |
| question | 6/15 (40%) | - |
| other | 12/13 (92%) | - |




## Every baseline mistake

- #15 "sure, see you at 5": expected **accept**, got counter 17:00 (counter 17:00, 60%)
- #16 "yess": expected **accept**, got handoff (other, 30%)
- #17 "Y": expected **accept**, got handoff (other, 30%)
- #18 "I'll come, thank you so much": expected **accept**, got handoff (other, 30%)
- #21 "chalega, 5 baje aata hoon": expected **accept**, got counter 17:00 (counter 17:00, 60%)
- #25 "ok nange 5 ge aagutte": expected **accept**, got counter 17:00 (counter 17:00, 60%)
- #26 "bartini sir": expected **accept**, got handoff (other, 30%)
- #27 "Accept": expected **accept**, got handoff (other, 30%)
- #30 "ಆಗಬಹುದು": expected **accept**, got handoff (other, 30%)
- #37 "not tomorrow sorry": expected **decline**, got handoff (other, 30%)
- #38 "can't make it at that time, keep me on the list": expected **decline**, got handoff (other, 30%)
- #44 "not possible this week": expected **decline**, got handoff (other, 30%)
- #47 "ಆಗೋದಿಲ್ಲ": expected **decline**, got handoff (other, 30%)
- #49 "pass this time": expected **decline**, got handoff (other, 30%)
- #52 "5.30 possible?": expected **counter 17:30**, got handoff (other, 30%)
- #53 "will 6pm work?": expected **counter 18:00**, got handoff (other, 30%)
- #54 "saade paanch baje aa sakta hoon?": expected **counter 17:30**, got handoff (other, 30%)
- #58 "ಐದೂವರೆಗೆ ಬರಬಹುದಾ?": expected **counter 17:30**, got handoff (question, 50%)
- #59 "क्या मैं 6 बजे आ सकता हूँ?": expected **counter 18:00**, got handoff (question, 50%)
- #61 "half past five instead?": expected **counter 17:30**, got handoff (other, 30%)
- #62 "could you do 4:30?": expected **counter 16:30**, got handoff (question, 50%)
- #63 "I finish work at 5, so 5:30 works better": expected **counter 17:30**, got handoff (other, 30%)
- #66 "can we make it 7pm": expected **counter 19:00**, got handoff (other, 30%)
- #67 "paune chhe baje?": expected **counter 17:45**, got handoff (other, 30%)
- #68 "is 5:40 fine?": expected **counter 17:40**, got handoff (other, 30%)
- #70 "530 pm ok?": expected **counter 17:30**, got accept (accept, 70%)
- #74 "ನಾಳೆ ಬರಲು ಆಗುವುದಿಲ್ಲ": expected **cancel**, got handoff (other, 30%)
- #92 "don't need it anymore, tooth is fine now": expected **cancel**, got handoff (other, 30%)
- #94 "sorry, naale aagalla": expected **cancel**, got handoff (other, 30%)
- #95 "plz cancl": expected **cancel**, got handoff (other, 30%)
- #114 "naale bartini": expected **confirm**, got handoff (other, 30%)
- #116 "जी, कल पहुँच जाऊँगा": expected **confirm**, got handoff (other, 30%)
- #120 "noted, thanks": expected **confirm**, got handoff (other, 30%)
- #141 "ok thanks": expected **handoff**, got confirm (confirm, 70%)
