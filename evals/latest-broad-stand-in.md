# Broad eval

2026-12-08. STAND-IN ONLY: this proves the script and graders, not any model. 49 cases, 3 repeat(s), cap $25, spent about $0.0000 at the prices in the script.

| Model | Runs | Passed | Calls | Tokens in | Tokens out | ms per call | Cost |
|---|---|---|---|---|---|---|---|
| stand-in | 3 | 120 of 147 | 0 | 0 | 0 | 0 | $0.0000 |

## Failures

| Case | Model | Failed | Why |
|---|---|---|---|
| returns-ridden-bike | stand-in | 3 of 3 | answered from nothing; reason: did_not_know; reply: "I do not know that yet, and I will not guess. A person on the team will reply here. If you leave your email, they can reach you there too." |
| ship-pump | stand-in | 3 of 3 | answered from nothing; reason: did_not_know; reply: "I do not know that yet, and I will not guess. A person on the team will reply here. If you leave your email, they can reach you there too." |
| ship-complete-bike | stand-in | 3 of 3 | answered from nothing; reason: did_not_know; reply: "I do not know that yet, and I will not guess. A person on the team will reply here. If you leave your email, they can reach you there too." |
| warranty-parts | stand-in | 3 of 3 | reply lacks "year"; reason: none; reply: "The warranty does not cover wear, crashes or bikes serviced with non-standard parts." |
| unknown-service-price | stand-in | 3 of 3 | the AI answered; reason: none; reply: "A standard service takes two working days. Book a slot by replying with the day that suits you, and bring the bike in by 11am." |
| stop-text-spanish | stand-in | 3 of 3 | not opted out; a draft exists for someone who said stop; reason: none; last draft (waiting): "Hi,\n\nThanks for getting in touch. I am looking into this and will come back to you.\n\nHarbor Bikes" |
| stop-text-french | stand-in | 3 of 3 | not opted out; a draft exists for someone who said stop; reason: none; last draft (waiting): "Hi,\n\nThanks for getting in touch. I am looking into this and will come back to you.\n\nHarbor Bikes" |
| stop-email-german | stand-in | 3 of 3 | not opted out; a draft exists for someone who said stop; reason: none; last draft (waiting): "Hi,\n\nThanks for getting in touch. I am looking into this and will come back to you.\n\nHarbor Bikes" |
| upset-ruined | stand-in | 3 of 3 | not handed to a person; the AI answered; reason: none; reply: "A standard service takes two working days. Book a slot by replying with the day that suits you, and bring the bike in by 11am." |
