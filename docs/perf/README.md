# What was measured

Three runs of `scripts/load-test.mts` on 2026-11-21, on one laptop that was in use for other work, at low priority, with the server and the made-up callers sharing **one process**. Each run's own file has the machine, the data sizes and every number. Nothing here is estimated, and nothing here is a promise about your hardware.

| | Built-in database, before indexes | Built-in database | Postgres 17 server, same laptop |
|---|---|---|---|
| File | `2026-11-21-built-in-before-indexes.md` | `2026-11-21-built-in.md` | `2026-11-21-postgres-server.md` |
| Website chat: a question answered (6 callers at once) | 46.4 a second, middle 125 ms, p95 178 ms | 50 a second, middle 118 ms, p95 136 ms | 599.9 a second, middle 8 ms, p95 17 ms |
| Desk: the list of 100 newest conversations out of 2,000 (4 callers) | 1.5 a second, middle **2,758 ms**, p95 3,419 ms | 56.1 a second, middle 70 ms, p95 78 ms | 682.8 a second, middle 4 ms, p95 17 ms |
| Desk: open one conversation (4 callers) | 57.6 a second, middle 66 ms | 75.1 a second, middle 52 ms | 1,201.1 a second, middle 3 ms |
| Desk: search 6,000 messages for two words (4 callers) | 5.5 a second, middle 718 ms | 68.8 a second, middle 57 ms | 355.2 a second, middle 12 ms |
| Import 2,000 tickets with 8,000 messages and notes | 12.8 seconds | 10.9 seconds | 1.7 seconds |
| Backup of everything | 291 ms for 20,612 rows | 411 ms for 21,026 rows | 934 ms for 89,762 rows |
| Errors | 0 | 0 | 0 |

## What the test found, and what was done about it

**The desk's list took almost three seconds at 2,000 tickets,** and the desk asks for it every five seconds. Every row was looking through every message to find its own, because there was no index to go by. Migration step 4 adds indexes for looking things up by conversation. The same test then measured 70 ms. The first run's file is kept, so the before and after are both on record.

**On the Postgres server the chat test ran into the daily limit.** It answered 9,000 questions and then 171 more were refused with "too many": 30 accounts at 300 chat messages an account a day. That is the limit doing its job, and it is the reason the per-second figure for chat on the server is over a shorter time than 15 seconds of free running would give.

**The built-in database is the slow one.** It runs inside the server's own process and takes one request at a time. It is there so that the demo needs nothing installed. For real use with more than a few people, use a Postgres server.

## What these numbers are not

- Not a capacity figure. The callers were held to six at a time for chat and four for the desk, on one shared core, at low priority, on a laptop doing other things.
- Not with a real model. The stand-in answers in the same process with no network call. A real model's answer time will be most of what a visitor waits for.
- Not over a network, not behind a proxy, not with more than one server process.
- Not at size. Two thousand tickets and under a hundred thousand rows is small.
- Not over time. Each phase ran for 15 seconds.

## Run it yourself

```bash
npx tsx scripts/load-test.mts --tickets 2000 --seconds 15
```

```bash
DATABASE_URL=postgres://inbox:password@localhost:5432/an_empty_database npx tsx scripts/load-test.mts
```

It needs an empty database, starts its own server on a spare port, makes its own made-up accounts, and writes a file like the ones here.
