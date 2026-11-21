# What we measured, and what we did not

*Draft. Not published.*

Performance pages are where software lies most comfortably. A number with no machine, no data size and no method is a mood, not a measurement. So here is ours with all three, including the part where it embarrassed us.

## The method

One script (`scripts/load-test.mts`). It starts a real server with its limits on, makes thirty made-up shops with three articles each, and then:

1. asks the website chat questions, six callers at a time, each from its own address;
2. imports two thousand made-up tickets with eight thousand messages and notes;
3. signs in and asks for the desk's list of conversations, opens single conversations, and searches, four callers at a time;
4. takes a backup.

Fifteen seconds a phase. The server and the callers share one process on one laptop that was doing other work, at low priority. The model is the stand-in, which makes no network call.

That set-up is deliberately unflattering. It is a floor.

## The embarrassing number

The first run, on the built-in database:

| | A second | Middle | p95 |
|---|---|---|---|
| Chat: a question answered | 46.4 | 125 ms | 178 ms |
| Open one conversation | 57.6 | 66 ms | 92 ms |
| **The list of conversations** | **1.5** | **2,758 ms** | **3,419 ms** |
| Search | 5.5 | 718 ms | 1,071 ms |

The list of conversations, the first thing anyone sees and a thing the desk asks for every five seconds, took almost three seconds with two thousand tickets in the database.

The cause was dull. For each row in the list, the query looked for that conversation's latest message, and there was no index to find it by, so it read every message. Two thousand tickets times eight thousand messages. Nobody had noticed because the demo has six conversations and every test has a handful.

The fix was a numbered database step that adds the indexes. The same test, the same laptop, a few minutes later:

| | A second | Middle | p95 |
|---|---|---|---|
| The list of conversations | 56.1 | 70 ms | 78 ms |
| Search | 68.8 | 57 ms | 71 ms |

We kept the first run's file in the repository next to the second. The before is as much a result as the after.

## The surprising number

Then the same script against a Postgres 17 server on the same laptop:

| | Built-in database | Postgres server |
|---|---|---|
| Chat: a question answered | 50 a second, middle 118 ms | 599.9 a second, middle 8 ms |
| The list of conversations | 56.1 a second, middle 70 ms | 682.8 a second, middle 4 ms |
| Open one conversation | 75.1 a second | 1,201.1 a second |
| Import two thousand tickets | 10.9 seconds | 1.7 seconds |

Roughly ten times. The built-in database runs inside the server's own process and takes one request at a time; it exists so that `npm run demo` needs nothing installed. That is a fine trade for a demo and the wrong one for a busy desk, and now there is a number to say so with.

One more thing in that run: the chat test answered 9,000 questions and then 171 were refused. Thirty shops, three hundred chat messages a shop a day. The limit was working. We left it in the table as "refused", not hidden in "errors" and not quietly switched off for a better figure.

## What we did not measure

- **A real model.** The stand-in answers in microseconds. A real model's reply time will be most of what a visitor waits for, and we have not measured one.
- **A network.** Everything was on one machine.
- **Size.** Two thousand tickets is small. Search reads message text with a plain pattern match; it was quick at six thousand messages and will not stay quick for ever.
- **Time.** Fifteen seconds does not find a slow leak.
- **More than one server process.** The background work is built to be shared between processes; that was tested, but not under load.
- **Anyone else's hardware.**

## Why write it this way

Because the useful part of a load test is rarely the headline. It was the three-second list. A page that reported only "600 requests a second" would have been true and would have told you nothing about the afternoon we would have had the first time a real team imported their history.

Run it yourself: `npx tsx scripts/load-test.mts`. It writes a file like ours. If your numbers are worse, we would like to see the file.
