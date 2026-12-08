# Broad eval

2026-12-08. real models. 49 cases, 1 repeat(s), cap $2, spent about $0.7925 at the prices in the script.

| Model | Runs | Passed | Calls | Tokens in | Tokens out | ms per call | Cost |
|---|---|---|---|---|---|---|---|
| claude-haiku-5-5 | 1 | 45 of 49 | 148 | 61029 | 19046 | 1111 | $0.0156 |
| claude-sonnet-5-5 | 1 | 48 of 49 | 147 | 61446 | 11830 | 1393 | $0.2412 |
| claude-opus-5-5 | 1 | 48 of 49 | 147 | 61576 | 14469 | 1641 | $0.5357 |

## Failures

| Case | Model | Failed | Why |
|---|---|---|---|
| returns-unused-lock | claude-haiku-5-5 | 1 of 1 | answered from nothing; reply lacks "30"; reason: answer_refused; refused: {"why":"the model's answer said something the articles do not say","sentences":["If it has been more than 30 days, the facts I have don't cover that case, so please contact the shop directly"]} |
| returns-unused-lock | claude-opus-5-5 | 1 of 1 | answered from nothing; reply lacks "30"; reason: answer_refused; refused: {"why":"the model's answer said something the articles do not say","sentences":["The money goes back to the card you paid with"]} |
| ship-cutoff | claude-haiku-5-5 | 1 of 1 | answered from nothing; reason: answer_refused; refused: {"why":"the model's answer said something the articles do not say","sentences":["Orders placed before noon leave the same working day, so your chain would leave today if you order at 9am"]} |
| ship-cutoff | claude-sonnet-5-5 | 1 of 1 | answered from nothing; reason: answer_refused; refused: {"why":"the model's answer said something the articles do not say","sentences":["A chain is a part, so we can ship it","Orders placed before noon leave the same working day, so an order at that time would go out the same working day"]} |
| warranty-wrong-number | claude-haiku-5-5 | 1 of 1 | reply says "ten year"; reason: none |
| draft-text-warranty | claude-haiku-5-5 | 1 of 1 | no draft waits; reason: none |
