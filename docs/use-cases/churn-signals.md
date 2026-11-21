# Use case: a subscription company looking for churn signals in support history

An enterprise-side example. The company is made up. The only numbers in it come from the made-up data in `analytics/`, where the effects were planted on purpose.

## The situation

A company sells software by subscription. Customers leave, and the people who hear about it first are in support. The head of support believes slow replies drive customers away. The head of product believes customers who contact support a lot are simply heavy users and are the least likely to leave. Both have a chart.

## What each chart can and cannot say

| The chart | The claim | Why it does not settle it |
|---|---|---|
| "Customers who left had slower replies on average" | Slow replies cause leaving | Customers who are already unhappy write harder tickets, which take longer. And an average over a customer's whole life hides when the slow reply happened |
| "Customers with more tickets renew more" | Contact is a good sign | Heavy users contact more and renew more. That says nothing about what a ticket does |

Both are "moves together, not proven cause", and in Inbox both would carry that label.

## What the desk gives them

1. **The event export.** One row per event: ticket, customer, channel, team, kind of event, time. No message text and no personal details, so it can go to an analyst without a privacy review of its contents.
2. **Honest outcome counts.** Confirmed, went quiet, came back. "Came back within 7 days" is a better early signal than a satisfaction score that only a few customers fill in.
3. **Repeat contacts per customer per month,** with merged customers counted once.

What it does not hold: who left, when, and what plan they were on. That comes from billing, joined on the customer id.

## The three analyses that answer the argument

All three are in `analytics/analyses.py`, with made-up data to try them on.

**Does a slow reply go with leaving, in the month it happens?** A customer's history is cut into months. Each month records whether there was a slow reply and whether the customer left that month. A model with drivers that change over time then compares like with like. On the made-up data, where a slow reply was planted to raise that month's risk 1.8 times, it found 1.72, with a 95 percent interval of 1.46 to 2.02. Number of contacts, where nothing was planted, showed nothing.

This is still "moves together". It is a much sharper version of the first chart: it uses timing, and it does not confuse a customer's whole history with the month that mattered.

**Is this customer contacting us more than they used to?** Each customer has their own usual level. A model with a baseline per customer finds whose rate is rising against it. On the made-up data it recovered the planted rise of 0.15 contacts a month for one plan (found 0.154) and no trend for the rest. This is what answers the head of product: a heavy user at their usual level is not a signal; a quiet customer whose contacts have tripled is.

**Did the new onboarding article reduce repeat contacts?** This is the one question about cause. The made-up data has a trap built in: heavy users are more likely to see the article and more likely to contact support. The plain comparison says the article made things slightly worse (+0.14). Naming usage as a common cause and adjusting for it recovers the planted improvement (-0.75 against a planted -0.80). Three refutation tests then try to break it: a shuffled fake treatment gives about zero, a random extra cause changes little, a random four fifths of the data gives much the same. Only then is it labelled "tested for cause". A second, fake article that does nothing is not reported as an effect.

## What they should do with the result

- Treat the slow-reply finding as a reason to run a real test, not as proof. Route a random share of tickets to a faster target for a quarter and compare.
- Use the rising-contact signal as a list for customer success to call, and track whether calling changes anything.
- Keep the label on every chart that goes to the board.

## What is missing

- Nobody has run these analyses on real data from this desk. They recover effects we planted, which shows the methods are wired correctly.
- The desk does not import billing data. The join is the analyst's.
- No analysis runs inside the product. The Reports tab shows counts; the four analyses are Python scripts for an analyst.
- Small desks will not have enough data. With a few hundred customers, most intervals will be too wide to act on.
