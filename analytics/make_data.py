"""
Made-up support data with effects planted on purpose, so each analysis can be checked against a known answer.

Nothing here is real. The numbers that drive it are written at the top so a reader can see what was planted:

  * Tickets from the "billing" topic take about twice as long to resolve as others (hazard ratio 0.5).
  * A customer whose tickets are answered slowly leaves sooner. Slow first replies raise the monthly risk of
    leaving (hazard ratio about 1.8 in months after a slow reply).
  * Each customer has their own usual rate of contacting support, and customers on the "legacy" plan contact support
    more each month as time goes on (a rising trend of 0.15 contacts per month). Others have no trend.
  * A new help article, shown to some customers, reduces their repeat contacts by 0.8 on average. Heavy users are
    both more likely to be shown the article AND contact support more, so a naive comparison gets the answer wrong.
  * A second "article", the placebo, does nothing at all.

Run:  python analytics/make_data.py   (writes CSV files to analytics/out/)
"""
import os
import numpy as np
import pandas as pd

PLANTED = {
    "billing_resolve_hazard_ratio": 0.5,
    "slow_reply_churn_hazard_ratio": 1.8,
    "legacy_contact_trend_per_month": 0.15,
    "article_effect_on_repeat_contacts": -0.8,
    "placebo_effect": 0.0,
}
SEED = 20270701
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "out")


def tickets(rng, n=3000):
    """One row per ticket: how long it took to resolve, or how long it has been open so far (not finished yet)."""
    topic = rng.choice(["billing", "shipping", "how_to"], size=n, p=[0.3, 0.3, 0.4])
    channel = rng.choice(["email", "text", "web"], size=n, p=[0.5, 0.2, 0.3])
    base_rate = 1 / 8.0  # per hour: a typical ticket resolves in about 8 hours
    rate = base_rate * np.where(topic == "billing", PLANTED["billing_resolve_hazard_ratio"], 1.0)
    true_hours = rng.exponential(1 / rate)
    # Each ticket has only been watched for some time; one still open at that point is "not finished yet" (censored).
    watched = rng.uniform(2, 60, size=n)
    resolved = true_hours <= watched
    return pd.DataFrame({"ticket_id": np.arange(1, n + 1), "topic": topic, "channel": channel,
                         "hours": np.minimum(true_hours, watched).round(2), "resolved": resolved.astype(int)})


def customer_months(rng, n=1500, months=18):
    """One row per customer per month they were still a customer: contacts that month, slow replies, and whether they left."""
    rows = []
    plan = rng.choice(["legacy", "standard"], size=n, p=[0.3, 0.7])
    usual = rng.gamma(shape=2.0, scale=0.5, size=n)  # each customer's own usual contacts per month
    base_leave = 0.03
    for c in range(n):
        for m in range(months):
            trend = PLANTED["legacy_contact_trend_per_month"] * m if plan[c] == "legacy" else 0.0
            contacts = rng.poisson(max(0.05, usual[c] + trend))
            slow = int(contacts > 0 and rng.random() < 0.25)  # a slow first reply happened this month
            risk = base_leave * (PLANTED["slow_reply_churn_hazard_ratio"] if slow else 1.0)
            left = int(rng.random() < risk)
            rows.append((c + 1, plan[c], m, m + 1, contacts, slow, left))
            if left:
                break
    return pd.DataFrame(rows, columns=["customer_id", "plan", "start", "stop", "contacts", "slow_reply", "left"])


def article_study(rng, n=4000):
    """One row per customer: were they shown the new article, how heavily they use the product, repeat contacts after."""
    heavy = rng.normal(0, 1, size=n)                      # usage: the hidden common cause
    p_shown = 1 / (1 + np.exp(-(0.9 * heavy)))            # heavy users see the article more often
    shown = (rng.random(n) < p_shown).astype(int)
    placebo = (rng.random(n) < 0.5).astype(int)           # a second "treatment" that does nothing
    repeat = 3.0 + 1.2 * heavy + PLANTED["article_effect_on_repeat_contacts"] * shown + PLANTED["placebo_effect"] * placebo + rng.normal(0, 1, size=n)
    return pd.DataFrame({"customer_id": np.arange(1, n + 1), "usage": heavy.round(3), "shown_article": shown, "shown_placebo": placebo, "repeat_contacts": repeat.round(3)})


def main():
    os.makedirs(OUT, exist_ok=True)
    rng = np.random.default_rng(SEED)
    tickets(rng).to_csv(os.path.join(OUT, "tickets.csv"), index=False)
    customer_months(rng).to_csv(os.path.join(OUT, "customer_months.csv"), index=False)
    article_study(rng).to_csv(os.path.join(OUT, "article_study.csv"), index=False)
    print("Wrote made-up data with planted effects to", OUT)


if __name__ == "__main__":
    main()
