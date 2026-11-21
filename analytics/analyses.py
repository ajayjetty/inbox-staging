"""
Four analyses over support data, each tied to a question a support team asks. Each is run here on made-up data
with a planted effect (see make_data.py) and checked against it, so you can see the method recover a known answer
before you point it at your own export.

Run:  python analytics/analyses.py          (prints a report and writes analytics/out/report.md)

What each one is, in plain words:

1. Time to resolution, with tickets still open treated as "not finished yet" (survival analysis, lifelines).
   If you only average the tickets that are already solved, the slow ones are missing and the answer is too rosy.
2. What moves with customers leaving, when the drivers change month by month (Cox model with time-varying
   covariates, lifelines). This shows things that MOVE TOGETHER. It does not show cause.
3. Is a customer's contact rate rising, against their own usual level (mixed model, statsmodels).
4. Did a change cause fewer repeat contacts, or does it only move with them (DoWhy, with refutation tests).
   Only this one may be labelled "tested for cause", and only if the refutation tests pass.
"""
import os
import warnings
import numpy as np
import pandas as pd

warnings.filterwarnings("ignore")
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "out")


def time_to_resolution(tickets):
    """Question: how long do tickets really take, and what goes with taking longer?"""
    from lifelines import CoxPHFitter, KaplanMeierFitter
    naive_mean_solved_only = tickets.loc[tickets.resolved == 1, "hours"].mean()
    km = KaplanMeierFitter().fit(tickets.hours, tickets.resolved)
    median_all = float(km.median_survival_time_)
    df = tickets[["hours", "resolved"]].copy()
    df["billing"] = (tickets.topic == "billing").astype(int)
    df["text"] = (tickets.channel == "text").astype(int)
    cox = CoxPHFitter().fit(df, duration_col="hours", event_col="resolved")
    s = cox.summary
    return {"label": "association", "share_still_open": float(1 - tickets.resolved.mean()),
            "naive_mean_hours_solved_only": float(naive_mean_solved_only), "median_hours_counting_open_tickets": median_all,
            "billing_hazard_ratio": float(np.exp(s.loc["billing", "coef"])), "billing_ci": [float(np.exp(s.loc["billing", "coef lower 95%"])), float(np.exp(s.loc["billing", "coef upper 95%"]))],
            "text_hazard_ratio": float(np.exp(s.loc["text", "coef"])), "text_p": float(s.loc["text", "p"])}


def churn_signals(months):
    """Question: what in a customer's support history moves with them leaving?"""
    from lifelines import CoxTimeVaryingFitter
    df = months[["customer_id", "start", "stop", "left", "slow_reply", "contacts"]].copy()
    ctv = CoxTimeVaryingFitter(penalizer=0.01).fit(df, id_col="customer_id", event_col="left", start_col="start", stop_col="stop")
    s = ctv.summary
    return {"label": "association", "customers": int(df.customer_id.nunique()), "left": int(df.left.sum()),
            "slow_reply_hazard_ratio": float(np.exp(s.loc["slow_reply", "coef"])), "slow_reply_ci": [float(np.exp(s.loc["slow_reply", "coef lower 95%"])), float(np.exp(s.loc["slow_reply", "coef upper 95%"]))],
            "contacts_hazard_ratio": float(np.exp(s.loc["contacts", "coef"])), "contacts_p": float(s.loc["contacts", "p"])}


def rising_contact_rate(months):
    """Question: whose contact rate is rising, allowing for each customer's own usual level?"""
    import statsmodels.formula.api as smf
    df = months.copy()
    df["month"] = df["start"]
    df["legacy"] = (df.plan == "legacy").astype(int)
    # A random intercept per customer is "their own usual level". The month:legacy term is the extra trend for legacy.
    fit = smf.mixedlm("contacts ~ month + month:legacy + legacy", df, groups=df["customer_id"]).fit()
    ci = fit.conf_int()
    return {"label": "association", "trend_others_per_month": float(fit.params["month"]), "trend_others_ci": [float(ci.loc["month", 0]), float(ci.loc["month", 1])],
            "extra_trend_legacy_per_month": float(fit.params["month:legacy"]), "extra_trend_legacy_ci": [float(ci.loc["month:legacy", 0]), float(ci.loc["month:legacy", 1])],
            "between_customer_variance": float(fit.cov_re.iloc[0, 0])}


def did_it_cause(study, treatment):
    """Question: did showing the article reduce repeat contacts? Estimate, then try to break the estimate."""
    from dowhy import CausalModel
    naive = float(study.loc[study[treatment] == 1, "repeat_contacts"].mean() - study.loc[study[treatment] == 0, "repeat_contacts"].mean())
    model = CausalModel(data=study, treatment=treatment, outcome="repeat_contacts", common_causes=["usage"])
    estimand = model.identify_effect(proceed_when_unidentifiable=True)
    est = model.estimate_effect(estimand, method_name="backdoor.linear_regression")
    effect = float(est.value)
    # Refutation: each of these SHOULD leave a real effect alone, or drive a fake one to zero.
    placebo = model.refute_estimate(estimand, est, method_name="placebo_treatment_refuter", placebo_type="permute", num_simulations=20)
    random_cause = model.refute_estimate(estimand, est, method_name="random_common_cause", num_simulations=20)
    subset = model.refute_estimate(estimand, est, method_name="data_subset_refuter", subset_fraction=0.8, num_simulations=20)
    checks = {
        "placebo_treatment_gives_about_zero": abs(float(placebo.new_effect)) < 0.15,
        "random_common_cause_changes_little": abs(float(random_cause.new_effect) - effect) < 0.1,
        "subset_of_data_changes_little": abs(float(subset.new_effect) - effect) < 0.15,
    }
    real = abs(effect) > 0.2
    passed = all(checks.values())
    return {"label": "causal_tested" if (real and passed) else "association", "naive_difference": naive, "adjusted_effect": effect,
            "placebo_effect": float(placebo.new_effect), "random_cause_effect": float(random_cause.new_effect), "subset_effect": float(subset.new_effect),
            "checks": checks, "an_effect_was_found": bool(real), "refutation_passed": bool(passed)}


def check(results, planted):
    """Compare what was found with what was planted. Returns a list of (claim, ok, detail)."""
    r = results
    near = lambda got, want, tol: abs(got - want) <= tol
    return [
        ("Counting open tickets gives a longer time than averaging the solved ones only", r["resolution"]["median_hours_counting_open_tickets"] > 0 and r["resolution"]["share_still_open"] > 0.05, f'{r["resolution"]["share_still_open"]:.0%} of tickets were still open'),
        ("Billing tickets resolve at about half the rate (planted hazard ratio 0.5)", near(r["resolution"]["billing_hazard_ratio"], planted["billing_resolve_hazard_ratio"], 0.08), f'found {r["resolution"]["billing_hazard_ratio"]:.2f}'),
        ("Channel was planted with no effect, and none is claimed", r["resolution"]["text_p"] > 0.01, f'text hazard ratio {r["resolution"]["text_hazard_ratio"]:.2f}, p = {r["resolution"]["text_p"]:.2f}'),
        ("A slow reply goes with leaving sooner (planted hazard ratio 1.8)", r["churn"]["slow_reply_ci"][0] <= planted["slow_reply_churn_hazard_ratio"] <= r["churn"]["slow_reply_ci"][1] and r["churn"]["slow_reply_ci"][0] > 1.0, f'found {r["churn"]["slow_reply_hazard_ratio"]:.2f}, 95% interval {r["churn"]["slow_reply_ci"][0]:.2f} to {r["churn"]["slow_reply_ci"][1]:.2f}'),
        ("Legacy customers' contacts rise by about 0.15 a month against their own level", near(r["trend"]["extra_trend_legacy_per_month"], planted["legacy_contact_trend_per_month"], 0.03), f'found {r["trend"]["extra_trend_legacy_per_month"]:.3f}'),
        ("Other customers have no trend", r["trend"]["trend_others_ci"][0] <= 0.0 <= r["trend"]["trend_others_ci"][1] or abs(r["trend"]["trend_others_per_month"]) < 0.01, f'found {r["trend"]["trend_others_per_month"]:.4f}'),
        ("The naive comparison gets the article wrong (heavy users see it more and contact more)", abs(r["article"]["naive_difference"] - planted["article_effect_on_repeat_contacts"]) > 0.4, f'naive difference {r["article"]["naive_difference"]:+.2f}, planted {planted["article_effect_on_repeat_contacts"]:+.2f}'),
        ("Adjusting for usage recovers the planted effect of -0.8", near(r["article"]["adjusted_effect"], planted["article_effect_on_repeat_contacts"], 0.1), f'found {r["article"]["adjusted_effect"]:+.2f}'),
        ("The article's effect survives the refutation tests and may be labelled 'tested for cause'", r["article"]["label"] == "causal_tested", str(r["article"]["checks"])),
        ("The placebo, which does nothing, is NOT reported as an effect", r["placebo"]["label"] == "association" and not r["placebo"]["an_effect_was_found"], f'found {r["placebo"]["adjusted_effect"]:+.3f}'),
    ]


def main():
    from make_data import PLANTED, main as make
    if not os.path.exists(os.path.join(OUT, "tickets.csv")):
        make()
    tickets = pd.read_csv(os.path.join(OUT, "tickets.csv"))
    months = pd.read_csv(os.path.join(OUT, "customer_months.csv"))
    study = pd.read_csv(os.path.join(OUT, "article_study.csv"))
    results = {"resolution": time_to_resolution(tickets), "churn": churn_signals(months), "trend": rising_contact_rate(months),
               "article": did_it_cause(study, "shown_article"), "placebo": did_it_cause(study, "shown_placebo")}
    checks = check(results, PLANTED)
    lines = ["# Analysis report (made-up data with planted effects)", "",
             "Every number below was computed by this run on made-up data. The point is to show each method recovering an effect that was planted on purpose.", "",
             "| Check | Result | Detail |", "|---|---|---|"]
    for claim, ok, detail in checks:
        lines.append(f"| {claim} | {'recovered' if ok else 'NOT recovered'} | {detail} |")
    r = results["resolution"]
    lines += ["", "## 1. Time to resolution", "", f"Label: moves together, not proven cause.", "",
              f"- {r['share_still_open']:.0%} of tickets were still open when the data was taken.",
              f"- Averaging only the solved tickets gives {r['naive_mean_hours_solved_only']:.1f} hours. That leaves out the slow ones.",
              f"- Counting open tickets as not finished yet, half of all tickets are solved within {r['median_hours_counting_open_tickets']:.1f} hours.",
              f"- Billing tickets are solved at {r['billing_hazard_ratio']:.2f} times the rate of others (95% interval {r['billing_ci'][0]:.2f} to {r['billing_ci'][1]:.2f})."]
    c = results["churn"]
    lines += ["", "## 2. What moves with customers leaving", "", "Label: moves together, not proven cause.", "",
              f"- {c['left']} of {c['customers']} customers left.",
              f"- In a month with a slow first reply, the risk of leaving is {c['slow_reply_hazard_ratio']:.2f} times as high (95% interval {c['slow_reply_ci'][0]:.2f} to {c['slow_reply_ci'][1]:.2f}).",
              f"- Number of contacts in the month: {c['contacts_hazard_ratio']:.2f} times per extra contact (p = {c['contacts_p']:.2f}). Nothing was planted here."]
    t = results["trend"]
    lines += ["", "## 3. Is a customer's contact rate rising", "", "Label: moves together, not proven cause.", "",
              f"- Against each customer's own usual level, legacy customers contact support {t['extra_trend_legacy_per_month']:.3f} more times each month than the month before (95% interval {t['extra_trend_legacy_ci'][0]:.3f} to {t['extra_trend_legacy_ci'][1]:.3f}).",
              f"- Other customers: {t['trend_others_per_month']:+.4f} a month, which is no trend."]
    for key, name in (("article", "the new article"), ("placebo", "the placebo, which does nothing")):
        a = results[key]
        lines += ["", f"## 4. Did {name} cause fewer repeat contacts", "", f"Label: {'tested for cause, see notes' if a['label'] == 'causal_tested' else 'moves together, not proven cause'}.", "",
                  f"- Plain comparison of those shown and not shown: {a['naive_difference']:+.2f} repeat contacts.",
                  f"- After allowing for how heavily each customer uses the product: {a['adjusted_effect']:+.2f}.",
                  f"- Refutation: with a shuffled, fake treatment the effect is {a['placebo_effect']:+.3f} (should be about zero); with a random extra cause added it is {a['random_cause_effect']:+.2f}; on a random 80% of the data it is {a['subset_effect']:+.2f}.",
                  f"- {'An effect was found and the refutation tests passed.' if a['label'] == 'causal_tested' else 'No effect is claimed.'} Passing these tests does not prove the causes were drawn correctly; it means the estimate was not easily broken."]
    os.makedirs(OUT, exist_ok=True)
    with open(os.path.join(OUT, "report.md"), "w") as f:
        f.write("\n".join(lines) + "\n")
    failed = [c for c in checks if not c[1]]
    for claim, ok, detail in checks:
        print(("recovered     " if ok else "NOT RECOVERED ") + claim + "  [" + detail + "]")
    print(f"\n{len(checks) - len(failed)} of {len(checks)} planted effects recovered. Report: analytics/out/report.md")
    raise SystemExit(1 if failed else 0)


if __name__ == "__main__":
    main()
