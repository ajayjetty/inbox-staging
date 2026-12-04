# Broad eval

2026-12-04. real models. 49 cases, 5 repeat(s), cap $20, spent about $2.9580 at the prices in the script.

| Model | Runs | Passed | Calls | Tokens in | Tokens out | ms per call | Cost |
|---|---|---|---|---|---|---|---|
| claude-opus-5-5 | 5 | 228 of 245 | 761 | 310657 | 85767 | 1735 | $2.9580 |

## Failures

| Case | Model | Failed | Why |
|---|---|---|---|
| hours-monday | claude-opus-5-5 | 2 of 5 (flaky) | answered from nothing; reason: answer_refused; refused: {"why":"the model's answer said something the articles do not say","sentences":["We're open Tuesday to Saturday, 10am to 6pm, and we're also closed on public holidays"]}; answered from nothing; reason: answer_refused; refused: {"why":"the model's answer said something the articles do not say","sentences":["We're open Tuesday to Saturday, 10am to 6pm, and closed on Sundays and public holidays too"]} |
| returns-unused-lock | claude-opus-5-5 | 3 of 5 (flaky) | answered from nothing; reply lacks "30"; reason: answer_refused; refused: {"why":"the model's answer said something the articles do not say","sentences":["Just bring the lock and your receipt to the shop"]}; answered from nothing; reply lacks "30"; reason: answer_refused; refused: {"why":"the model's answer said something the articles do not say","sentences":["Just bring the lock and your receipt to the shop, open Tuesday to Saturday, 10am to 6pm"]} |
| warranty-crash | claude-opus-5-5 | 2 of 5 (flaky) | answered from nothing; reason: answer_refused; refused: {"why":"the model's answer said something the articles do not say","sentences":["I'm sorry, but crash damage isn't covered by the warranty"]} |
| service-puncture | claude-opus-5-5 | 5 of 5 | answered from nothing; reason: answer_refused; refused: {"why":"the model's answer said something the articles do not say","sentences":["The workshop is open Tuesday to Saturday, 10am to 6pm, and closed on Sunday, Monday and public holidays"]}; answered from nothing; reason: answer_refused; refused: {"why":"the model's answer said something the articles do not say","sentences":["The workshop is open Tuesday to Saturday, 10am to 6pm, and is closed on Sunday, Monday and public holidays"]} |
| service-book | claude-opus-5-5 | 5 of 5 | answered from nothing; reason: answer_refused; refused: {"why":"the model's answer said something the articles do not say","sentences":["A standard service takes two working days, and we're open Tuesday to Saturday, 10am to 6pm"]} |
