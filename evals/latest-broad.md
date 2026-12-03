# Broad eval

2026-12-03. real models. 49 cases, 3 repeat(s), cap $0.5, spent about $0.0493 at the prices in the script.

| Model | Runs | Passed | Calls | Tokens in | Tokens out | ms per call | Cost |
|---|---|---|---|---|---|---|---|
| claude-haiku-5-5 | 3 | 140 of 147 | 448 | 185311 | 61535 | 1147 | $0.0493 |

## Failures

| Case | Model | Failed | Why |
|---|---|---|---|
| returns-ridden-bike | claude-haiku-5-5 | 1 of 3 (flaky) | answered from nothing; reason: answer_refused; refused: {"why":"the model's answer said something the articles do not say","sentences":["A ridden bike is still covered by our warranty, though, so if you have a fault or a problem with it, we can look at that for you"]} |
| ship-cutoff | claude-haiku-5-5 | 3 of 3 | answered from nothing; reason: answer_refused; refused: {"why":"the model's answer said something the articles do not say","sentences":["Since 9am is before noon, yours will leave today if it's a working day"]}; answered from nothing; reason: answer_refused; refused: {"why":"the model's answer said something the articles do not say","sentences":["Orders placed before noon leave the same working day, so a chain ordered at 9am should leave today"]} |
| warranty-wrong-number | claude-haiku-5-5 | 3 of 3 | reply says "ten year"; reason: none |
