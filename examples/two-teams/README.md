# Example: a desk with two teams

A made-up software company with a Billing team and a Technical team.

What the setup file does:

- **Hours:** Monday to Friday in the Europe/Lisbon time zone, closed on two holidays.
- **Targets:** first reply within 120 business minutes, resolved within 960. A warning at 75 percent. An unanswered ticket goes up one priority after 240 business minutes.
- **Routing:** money words go to Billing (given to the least busy person). Outage words go to Technical as urgent. Texts are high priority. Everything else goes to Technical, in turn.
- **AI rules:** never say "guarantee" or "refund approved". Chargebacks, legal questions, account cancellation and data breaches always go to a person.
- **Satisfaction:** when a ticket is solved, a question is prepared as a draft. A person sends it.

## Load it

The demo keeps its data in memory, so use a database on disk:

```bash
INBOX_DATA_DIR=./data npm run demo
```

Stop it (Ctrl+C), then:

```bash
INBOX_DATA_DIR=./data npx tsx scripts/apply-setup.mts examples/two-teams/setup.json maya@harborbikes.example
```

Start it again with `INBOX_DATA_DIR=./data npm start` and look at the Setup tab.

## Proof

`tests/example-two-teams.test.ts` loads this file and checks where four kinds of message land. The two shell commands above were not run by the build session; the test calls the same function the script calls.
