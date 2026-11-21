# Load test: Postgres server

Measured 2026-11-21T22:49:00.372Z by `scripts/load-test.mts`. Every number below was measured in that run. Nothing is estimated.

## Where and how

- Machine: Apple M5, 10 cores, 16 GB of memory, Darwin 25.5.0. A laptop in use for other work at the same time, with the test run at low priority (`nice -n 10`). Load average when the run ended: 4.74, 5.02, 5.08.
- Node v22.20.0. Database: a Postgres server on the same machine, reached over TCP.
- The server and the made-up callers ran in **one process**, so they shared one processor core. A separate load generator would get more out of the same server.
- Model: the stand-in (no network call). A real model adds its own time to every chat answer and draft.
- Rate limits were **on**, as shipped. Each made-up caller had its own address.
- Data: 30 accounts with 3 articles each. After the import: 11000 conversations, 24000 messages, 400 customers, 33032 audit rows.

## Requests

Times are in milliseconds, for requests that succeeded. "Refused" means answered 429 by a rate limit, which is the limit working.

| What | Succeeded | Per second | Middle (p50) | p95 | p99 | Slowest | Refused | Errors |
|---|---|---|---|---|---|---|---|---|
| Website chat: ask a question, get an answer | 9000 | 599.9 | 8 | 16.5 | 19.8 | 48.8 | 171 | 0 |
| Desk: the list of conversations (100 newest, with reply-time targets) | 10243 | 682.8 | 4.3 | 16.7 | 18.3 | 25.7 | 0 | 0 |
| Desk: open one conversation | 18023 | 1201.1 | 3.2 | 4.1 | 5 | 10.3 | 0 | 0 |
| Desk: search all messages for two words | 2843 | 355.2 | 11.6 | 15.5 | 16.8 | 20.6 | 0 | 0 |

## Bulk work

| What | Measured |
|---|---|
| Creating 30 accounts with 3 articles each | 843 ms |
| Importing 2000 tickets (6000 messages, 2000 internal notes, 400 new customers) in one go | 1716 ms, which is 1166 tickets a second |
| Backing up everything (89762 rows) | 934 ms, a file of 3178 kB |

## What this does not tell you

- How it behaves with a real model, a real mail provider or a real text carrier in the path.
- How it behaves across a network, behind a proxy, or with more than one server process.
- Anything about a larger database than the one above, or about many hours of running.
- The most it can do: the callers were held to 6 at a time for chat and 4 for the desk, on a shared core, at low priority.
