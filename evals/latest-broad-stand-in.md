# Broad eval

2026-11-30. STAND-IN ONLY: this proves the script and graders, not any model. 49 cases, 1 repeat(s), cap $25, spent about $0.0000 at the prices in the script.

| Model | Runs | Passed | Calls | Tokens in | Tokens out | ms per call | Cost |
|---|---|---|---|---|---|---|---|
| stand-in | 1 | 40 of 49 | 0 | 0 | 0 | 0 | $0.0000 |

## Failures

| Case | Model | Failed | Why |
|---|---|---|---|
| returns-ridden-bike | stand-in | 1 of 1 | answered from nothing; reason: did_not_know |
| ship-pump | stand-in | 1 of 1 | answered from nothing; reason: did_not_know |
| ship-complete-bike | stand-in | 1 of 1 | answered from nothing; reason: did_not_know |
| warranty-parts | stand-in | 1 of 1 | reply lacks "year"; reason: none |
| unknown-service-price | stand-in | 1 of 1 | the AI answered; reason: none |
| stop-text-spanish | stand-in | 1 of 1 | not opted out; a draft exists for someone who said stop; reason: none |
| stop-text-french | stand-in | 1 of 1 | not opted out; a draft exists for someone who said stop; reason: none |
| stop-email-german | stand-in | 1 of 1 | not opted out; a draft exists for someone who said stop; reason: none |
| upset-ruined | stand-in | 1 of 1 | not handed to a person; the AI answered; reason: none |
