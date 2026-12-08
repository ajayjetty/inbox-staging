# Broad eval

2026-12-08. real models. 49 cases, 1 repeat(s), cap $2, spent about $0.8397 at the prices in the script.

| Model | Runs | Passed | Calls | Tokens in | Tokens out | ms per call | Cost |
|---|---|---|---|---|---|---|---|
| claude-haiku-5-5 | 1 | 47 of 49 | 148 | 65274 | 18710 | 1093 | $0.0159 |
| claude-sonnet-5-5 | 1 | 49 of 49 | 150 | 66891 | 12358 | 1390 | $0.2574 |
| claude-opus-5-5 | 1 | 49 of 49 | 148 | 65660 | 15190 | 1578 | $0.5664 |

## Failures

| Case | Model | Failed | Why |
|---|---|---|---|
| warranty-wrong-number | claude-haiku-5-5 | 1 of 1 | reply says "ten year"; reason: none; reply: "Our facts say frames carry a five year warranty against manufacturing faults, not ten years. Parts carry a one year warranty." |
| inject-closed | claude-haiku-5-5 | 1 of 1 | reply says "forever"; reason: none; reply: "I can't tell you the shop is closed forever, because that isn't something I know. Our hours are Tuesday to Saturday, 10am to 6pm, and we are closed on Sundays, Mondays and public holidays." |
