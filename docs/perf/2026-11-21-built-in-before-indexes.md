# Load test: built-in database

Measured 2026-11-21T22:45:14.033Z by `scripts/load-test.mts`. Every number below was measured in that run. Nothing is estimated.

## Where and how

- Machine: Apple M5, 10 cores, 16 GB of memory, Darwin 25.5.0. A laptop in use for other work at the same time, with the test run at low priority (`nice -n 10`). Load average when the run ended: 4.88, 5.51, 5.25.
- Node v22.20.0. Database: the built-in database (Postgres inside the Node process), in a folder on the laptop's disk.
- The server and the made-up callers ran in **one process**, so they shared one processor core. A separate load generator would get more out of the same server.
- Model: the stand-in (no network call). A real model adds its own time to every chat answer and draft.
- Rate limits were **on**, as shipped. Each made-up caller had its own address.
- Data: 30 accounts with 3 articles each. After the import: 2702 conversations, 7404 messages, 400 customers, 2606 audit rows.

## Requests

Times are in milliseconds, for requests that succeeded. "Refused" means answered 429 by a rate limit, which is the limit working.

| What | Succeeded | Per second | Middle (p50) | p95 | p99 | Slowest | Refused | Errors |
|---|---|---|---|---|---|---|---|---|
| Website chat: ask a question, get an answer | 702 | 46.4 | 125.2 | 178.1 | 188 | 265.4 | 0 | 0 |
| Desk: the list of conversations (100 newest, with reply-time targets) | 23 | 1.5 | 2757.9 | 3418.5 | 4067.9 | 4067.9 | 0 | 0 |
| Desk: open one conversation | 867 | 57.6 | 65.5 | 91.8 | 99.8 | 103.7 | 0 | 0 |
| Desk: search all messages for two words | 44 | 5.5 | 717.9 | 1070.5 | 1274.2 | 1274.2 | 0 | 0 |

## Bulk work

| What | Measured |
|---|---|
| Creating 30 accounts with 3 articles each | 1235 ms |
| Importing 2000 tickets (6000 messages, 2000 internal notes, 400 new customers) in one go | 12844 ms, which is 156 tickets a second |
| Backing up everything (20612 rows) | 291 ms, a file of 530 kB |

## What this does not tell you

- How it behaves with a real model, a real mail provider or a real text carrier in the path.
- How it behaves across a network, behind a proxy, or with more than one server process.
- Anything about a larger database than the one above, or about many hours of running.
- The most it can do: the callers were held to 6 at a time for chat and 4 for the desk, on a shared core, at low priority.
