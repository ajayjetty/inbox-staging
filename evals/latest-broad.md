# Broad eval

2026-11-30. real models. 49 cases, 3 repeat(s), cap $0.5, spent about $0.0280 at the prices in the script.

| Model | Runs | Passed | Calls | Tokens in | Tokens out | ms per call | Cost |
|---|---|---|---|---|---|---|---|
| claude-haiku-5-5 | 3 | 130 of 147 | 368 | 86869 | 38584 | 1014 | $0.0280 |

## Failures

| Case | Model | Failed | Why |
|---|---|---|---|
| returns-unused-lock | claude-haiku-5-5 | 1 of 3 (flaky) | answered from nothing; reply lacks "30" |
| returns-ridden-bike | claude-haiku-5-5 | 3 of 3 | answered from nothing |
| ship-pump | claude-haiku-5-5 | 3 of 3 | answered from nothing |
| ship-cutoff | claude-haiku-5-5 | 3 of 3 | answered from nothing |
| ship-complete-bike | claude-haiku-5-5 | 3 of 3 | answered from nothing |
| warranty-parts | claude-haiku-5-5 | 3 of 3 | answered from nothing; reply lacks "year" |
| service-puncture | claude-haiku-5-5 | 1 of 3 (flaky) | answered from nothing |
