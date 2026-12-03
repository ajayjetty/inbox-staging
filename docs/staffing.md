# How many people, and when

On the **Reports** tab, under "How many people, and when", Inbox forecasts customer messages for each hour of the week and works out how many people are needed to start replies in time.

## What you give it

- **Minutes per reply.** How long one reply takes a person, on average. Inbox cannot measure this: it sees when a reply is sent, not how long someone worked on it.
- **Start replies within, and for what share.** Your target, for example 80 per cent of messages within 30 minutes.
- **Weeks of history.** From 2 to 26 full weeks, Monday to Sunday, before this one. The default is 8.
- **Time on other things.** Breaks, meetings and other work, as a share of paid time. Leave it at 0 to count every paid hour as time for replies.

Nothing has a made-up default. A target or a handling time that is left blank is refused.

## What it does

1. **Forecast.** For each of the 168 hours of the week: the average number of customer messages in that hour over your last full weeks, and the busiest of those weeks beside it. Junk is left out. Weeks before your desk had any messages are not counted as weeks of zero. Hours are in your desk's time zone (Setup, hours).
2. **Closed hours.** Messages that arrive while you are closed wait for you to open, so they are added to the first open hour's work. Those hours are marked with an asterisk.
3. **People.** The Erlang C queue model, the usual one for staffing a contact centre, gives the fewest people who meet your target in each hour. A second figure, in brackets, is for the busiest week.
4. **Check.** The same method forecasts your last full week from the weeks before it, and the page shows how far off that was. This is the forecast's measured error on your own data, not a claim.

## Limits

- **The forecast is simple on purpose.** It repeats your recent weeks. It does not know about a sale, a holiday or growth, and the check on the last week shows how much that matters for you.
- **Erlang C assumes each message is worked as it comes, one at a time.** That fits chat. Email and text can wait without the customer hanging up, so for them it errs on the side of more people.
- **Only messages are counted**, not phone calls or work outside the desk.
- **It needs at least two full weeks** of messages, and says so when there are fewer.

Tested in `tests/staffing.test.ts`, including Erlang C against the textbook formula, the hour of arrival in another time zone across a clock change, and the check on the last week.
