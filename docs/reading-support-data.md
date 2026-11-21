# Reading support data without fooling yourself

Support data is easy to count and easy to misread. This guide covers what the Reports tab shows, what each number can and cannot tell you, and how to go further with the analysis notebooks. The library facts and their sources are in `docs/STATE-OF-THE-ART.md`, section 5.

![The Reports tab: stat tiles, then charts that each say what kind of claim they make](img/reports.jpg)

## Every chart says what kind of claim it makes

| Label | What it means | Example |
|---|---|---|
| **Counts** | We counted something. Nothing is being compared or explained | New tickets per week |
| **Moves together, not proven cause** | Two things differ together. One may cause the other, or both may follow from something else | Time to solve by team. Teams get different kinds of ticket, so a slower team is not shown to be worse |
| **Tested for cause, see notes** | An effect was estimated and then attacked with tests designed to break it, and it held. The note says how | Only analyses with refutation tests may carry this |

A chart with no label is not drawn. That is enforced in code, on the server and in the page.

## "Resolved" is three different things

Many desks count a conversation as resolved when the customer does not write again. Silence is also what a customer who gave up sounds like. Inbox counts them apart:

| Count | What it is |
|---|---|
| **The customer confirmed it** | Their last message after your answer was a clear thank-you ("thanks, that worked"), or they rated it 4 or 5 |
| **Went quiet after our answer** | Solved or answered, and then nothing. You do not know whether they were helped |
| **Came back** | They wrote again within the window you choose (7 days by default) after the ticket was solved |
| **Still open** | Not solved |

A separate tile shows **"answered by the AI alone, then silence"**. That is the number an outcome-priced AI agent would bill as resolutions. Compare it with "confirmed" before you believe it.

How to use it: watch "came back" as a share of what you solved. If it rises after you change something, such as a new saved reply, a new article or a faster target, the change may be making answers worse, not faster.

Limits: "confirmed" relies on a short list of English thank-you phrases and on ratings. A customer who is satisfied and says nothing is counted as "went quiet". That is the point: you do not know.

## Reply and resolve times

Shown as the **middle value** (half are faster) and the **nine-in-ten value** (nine in ten are faster), by channel, team and week.

- An average hides the slow tail. One ticket that took a week drags an average far from what most customers saw. The middle value does not move; the nine-in-ten value shows the tail.
- These are clock minutes. The targets on a ticket count business minutes. A ticket that arrives at 6pm and is answered at 9am shows as 15 hours here and as on time there. Both are true.
- **Tickets with no reply yet are counted but not timed.** The same goes for tickets not yet solved. That makes the time look better than it is when a lot is still open. The first analysis below fixes that.

## Repeat contacts

A contact is a new ticket, or a customer writing again on a ticket that had been solved. Several messages inside one open ticket are one contact. A thank-you or a rating is not a contact. Customers you have merged count as one person.

A customer who contacts you often is not necessarily unhappy. They may simply use the product more. See analysis 3.

## Topics

Tickets are grouped by the rarer words their first messages share. It is simple and word-based: it will find "the helmet returns" and "the late parcels". It will not find a theme people describe in different words, and a one-off message is left out. The research names a stronger method (topic modelling on embeddings); it is not built in.

## Model cost

Every call to a model is recorded with its size in tokens against its ticket. **Inbox ships with no prices.** Set `INBOX_PRICE_IN_PER_MTOK` and `INBOX_PRICE_OUT_PER_MTOK` from your own bill and the reports show cost per month and per conversation. Unset, they show token counts. The stand-in model records nothing and costs nothing.

## Reviewing answers by sample

Pick ten AI answers nobody has looked at. Mark each right or wrong. The share that was right, week by week, is your own measure of answer quality on real questions, which a fixed question set cannot give you. An answer marked wrong goes on the list of answers to fix.

Ten a week is a small sample: eight right out of ten does not tell you much apart from nine. Watch the trend over months.

## Going further: the four analyses

`analytics/` has four analyses in Python, each run on made-up data with an effect planted on purpose, so you can watch the method recover a known answer before pointing it at your own data. One run's output is in `docs/analytics/report-example.md`.

| Question | The trap | The method | Library |
|---|---|---|---|
| How long do tickets really take? | Averaging only the solved tickets leaves out the slow ones still open | Treat an open ticket as "not finished yet" | `lifelines` |
| What in support history moves with customers leaving? | Drivers change month by month; a customer's bad month matters when it happens | A model where the drivers can change over time | `lifelines` |
| Whose contact rate is rising? | Some customers always contact you a lot | Compare each customer with their own usual level | `statsmodels` |
| Did a change cause fewer repeat contacts? | The customers who got the change differ from those who did not | Name the common cause, estimate, then try to break the estimate | `DoWhy` |

In the made-up article study, heavy users were both more likely to see the new article and more likely to contact support. The plain comparison said the article made things slightly **worse**. Allowing for usage recovered the planted improvement, and the refutation tests left it standing. A second, fake "article" that does nothing was correctly not reported as an effect.

## Rules of thumb

1. Ask what a number would look like if things were going badly. If it would look the same, it is not telling you much.
2. Prefer the middle value and the nine-in-ten value to an average.
3. Count what is unfinished. Open tickets and customers who have not left yet are data.
4. Compare a customer with themselves before comparing them with others.
5. Before claiming a cause, write down what else could explain it, and test that.
6. Read the interval, not just the number. With a few hundred tickets most intervals are wide.

## Not proven

The reports are tested on made-up tickets with known answers. The notebooks recover effects we planted. None of it has been run on real support data.
