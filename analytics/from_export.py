"""
Turn the desk's own event export into the tables the analyses read.

  1. In the desk, download the export:  /api/desk/export/events.csv?from=2027-01-01&to=2027-07-01
  2. python analytics/from_export.py path/to/inbox-events.csv

It prints how many tickets there are, how many are still open, and the time to resolution counting open tickets as
not finished yet. It also writes analytics/out/tickets_from_export.csv in the shape analyses.py reads.

The export has ids, times and kinds of event only. It has no message text and no names, emails or phone numbers.
"""
import os
import sys
import pandas as pd

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "out")


def tickets_from_events(events):
    """One row per ticket: hours from its first message to its first 'solved', or to the last event seen if never solved."""
    events = events.copy()
    events["at"] = pd.to_datetime(events["at"], utc=True)
    end_of_data = events["at"].max()
    rows = []
    for ticket_id, g in events.groupby("ticket_id"):
        created = g.loc[g.event == "created", "at"].min()
        if pd.isna(created):
            continue
        solved = g.loc[g.event == "solved", "at"].min()
        first_reply = g.loc[g.event == "person_reply", "at"].min()
        stop = solved if not pd.isna(solved) else end_of_data
        rows.append({"ticket_id": int(ticket_id), "channel": g.channel.iloc[0], "customer_id": g.customer_id.iloc[0],
                     "hours": round(max((stop - created).total_seconds() / 3600, 0.01), 2), "resolved": int(not pd.isna(solved)),
                     "first_reply_hours": None if pd.isna(first_reply) else round((first_reply - created).total_seconds() / 3600, 2),
                     "came_back": int(((g.event == "customer_message") & (g["at"] > solved)).any()) if not pd.isna(solved) else 0})
    return pd.DataFrame(rows)


def main(path):
    events = pd.read_csv(path)
    need = ["ticket_id", "customer_id", "channel", "team_id", "event", "at", "value"]
    if list(events.columns) != need:
        raise SystemExit(f"That file does not have the export's columns. Expected: {', '.join(need)}")
    tickets = tickets_from_events(events)
    os.makedirs(OUT, exist_ok=True)
    tickets.to_csv(os.path.join(OUT, "tickets_from_export.csv"), index=False)
    print(f"Tickets: {len(tickets)}. Solved: {int(tickets.resolved.sum())}. Still open: {int((1 - tickets.resolved).sum())}. Came back after being solved: {int(tickets.came_back.sum())}.")
    if tickets.resolved.sum() >= 1:
        from lifelines import KaplanMeierFitter
        km = KaplanMeierFitter().fit(tickets.hours, tickets.resolved)
        median = km.median_survival_time_
        print("Half of all tickets are solved within " + (f"{median:.1f} hours" if median != float("inf") else "a time longer than this data covers (more than half are still open)") + ", counting open tickets as not finished yet.")
        print(f"Averaging only the solved tickets would say {tickets.loc[tickets.resolved == 1, 'hours'].mean():.1f} hours.")
    if len(tickets) < 100:
        print("Note: with fewer than 100 tickets these numbers are rough. The four analyses in analyses.py need far more data than this to say anything.")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("Usage: python analytics/from_export.py path/to/inbox-events.csv")
    main(sys.argv[1])
