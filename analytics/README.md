# Analysis notebooks

Four analyses over support data, each tied to a question a support team asks, each run on made-up data with an effect planted on purpose so you can see the method recover a known answer.

The desk itself does not need Python. This folder is for studying data you export from it.

## Set up

```bash
python3 -m venv analytics/.venv
```

```bash
analytics/.venv/bin/pip install -r analytics/requirements.txt
```

The libraries take a few hundred megabytes of disk.

## Run on the made-up data

```bash
analytics/.venv/bin/python analytics/make_data.py
```

```bash
analytics/.venv/bin/python analytics/analyses.py
```

It prints ten checks, one per planted effect, and writes `analytics/out/report.md`. A copy of one run is kept at `docs/analytics/report-example.md`.

| # | Question | Method | Library | What was planted |
|---|---|---|---|---|
| 1 | How long do tickets really take, when many are still open? | Survival analysis: an open ticket counts as "not finished yet" | `lifelines` | Billing tickets resolve at half the rate. Channel has no effect |
| 2 | What in support history moves with customers leaving? | Cox model with drivers that change month by month | `lifelines` | A slow reply raises that month's risk of leaving 1.8 times |
| 3 | Whose contact rate is rising, against their own usual level? | Mixed model: each customer has their own baseline | `statsmodels` | Legacy-plan customers contact support 0.15 more each month |
| 4 | Did a new article cause fewer repeat contacts? | Effect estimate, then refutation tests that try to break it | `DoWhy` | The article cuts repeat contacts by 0.8. A placebo does nothing. Heavy users see the article more and contact more, so the plain comparison points the wrong way |

Analyses 1 to 3 show things that move together. Only analysis 4 may be labelled "tested for cause", and only when an effect is found and the refutation tests pass. Passing them does not prove the cause; it means the estimate was not easily broken.

## Run on your own data

Download the event export from the desk (Reports tab, "Download the event log"), then:

```bash
analytics/.venv/bin/python analytics/from_export.py path/to/inbox-events.csv
```

This turns the export into one row per ticket and runs the first analysis. The export has ids, times and kinds of event only: no message text, no names, no emails, no phone numbers.

Analyses 2 to 4 need facts the desk does not hold: who stopped being a customer and when, which plan each customer is on, who was shown a change. You add those from your own systems, keyed by `customer_id`, in the shapes `make_data.py` writes.

## Before you believe a result on real data

- **Have enough of it.** The made-up sets have thousands of rows. A few hundred tickets will give wide intervals. Read the interval, not just the number.
- **An effect that moves together is not a cause.** Customers who contact support often may leave more, or may simply use the product more.
- **For a cause, draw what causes what first.** Analysis 4 only works because the hidden common cause (how heavily a customer uses the product) is named. Leave it out and the answer is wrong, as the "plain comparison" line in the report shows.
- **Nothing here has been run on real support data.** It recovers effects we planted. That shows the methods are wired up correctly, not that they will find something in yours.
