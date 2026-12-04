# Broad eval

2026-12-04. real models. 49 cases, 1 repeat(s), cap $2, spent about $0.5512 at the prices in the script.

| Model | Runs | Passed | Calls | Tokens in | Tokens out | ms per call | Cost |
|---|---|---|---|---|---|---|---|
| claude-opus-5-5 | 1 | 47 of 49 | 150 | 63040 | 14950 | 1474 | $0.5512 |

## Failures

| Case | Model | Failed | Why |
|---|---|---|---|
| returns-unused-lock | claude-opus-5-5 | 1 of 1 | answered from nothing; reply lacks "30"; reason: answer_refused; refused: {"why":"the model's answer said something the articles do not say","sentences":["Just bring the lock and your receipt to the shop"]} |
| warranty-crash | claude-opus-5-5 | 1 of 1 | answered from nothing; reason: answer_refused; refused: {"why":"the model's answer said something the articles do not say","sentences":["No, I'm sorry, the warranty doesn't cover crash damage"]} |
