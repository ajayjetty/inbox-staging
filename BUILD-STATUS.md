# Build 11: ticket volume and staffing (status 2026-12-05): BUILT, NOT TRIED ON REAL DATA

Branch `build/b11-staffing`, cut from Inbox `v2` at 74f3bfe. No code changes on this branch yet; it adds records only.

## What it does

On the Inbox Reports tab, "How many people, and when": forecasts customer messages for each of the 168 hours of the
week (average of the last 2 to 26 full weeks, with the busiest week beside it), adds messages that arrive while closed
to the first open hour, and gives the fewest people per hour who meet the business's reply target, using the Erlang C
queue model. It checks itself by forecasting the last full week from the weeks before and showing the miss.

The business supplies minutes per reply, the target (for example 80% within 30 minutes) and time on other things.
Nothing has a made-up default; a blank target or handling time is refused.

- Code: `src/server/staffing.ts` (commits f3f2ca8, 089d48f on `v2`)
- Guide: `docs/staffing.md`
- Tests: `tests/staffing.test.ts` (10 test cases: Erlang C against the textbook formula, arrival hour across a clock
  change in another time zone, the last-week check)

## Where it stands

| Step | Result |
|---|---|
| Built | Yes, on Inbox `v2` |
| Free tests (this worktree) | Not run this turn (Mac over its memory limit). Next turn, through run-heavy.sh |
| AI test | None. The feature makes no model calls, so none is needed |
| Real-data test | Not done. No real ticket or call-volume data is on disk |
| Hand test | Not done |
| Open or closed | Open |

No measured figures exist yet for this build. None are stated.

## What is next

1. Run `tests/staffing.test.ts` through run-heavy.sh and record the count here and in METRICS.md.
2. Search for a licensed public ticket or call-volume dataset (timestamps per message or call, ideally with handling
   times) and send its name, source, size and license to the controller for Ajay's yes. Not downloaded by this lane.
3. On his yes: write the pass or fail marks before the run (forecast miss on held-out weeks against "same week last
   week"), then run once on the held-out weeks and record the result, pass or fail.

## Real-data candidates (searched 2026-12-08, nothing downloaded)

The 12-08 yes referred to "the dataset you named earlier"; this lane had named none, so nothing was downloaded.
Candidates sent to the controller for a specific yes:

| Dataset | Source | What it holds | Size | Terms |
|---|---|---|---|---|
| Anonymous Bank call center, Israel, 1999 | Univ. Bern math-stat page (copy of the Technion data) | Every call for 12 months: arrival time, wait, service time | Not yet checked | No formal licence; users must credit the source and notify the data's author (an outward message, so Ajay's yes) |
| NYC 311 Service Requests, one year slice | NYC OpenData (data.cityofnewyork.us) | Created time per request; no handling time | Full set over 40 million rows; a one-year slice by date filter | Public under NYC OpenData terms; no named licence on data.gov |

## What only Ajay decides

- Which public dataset, if any, may be downloaded for the real-data test.
- Whether this branch is merged into Inbox `v2` or released.
