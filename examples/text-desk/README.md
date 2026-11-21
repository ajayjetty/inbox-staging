# Example: appointment questions by text, for a service business

A made-up heating and plumbing firm that answers customers by text.

What the setup file does:

- **Four short articles** written for text-length answers: booking, moving or cancelling, prices, areas covered. They say "a visit (an appointment)" on purpose: customers write "appointment", and word search only finds the words an article uses. The price article starts "How much a visit costs" for the same reason: without it, "How much is a call-out?" matched the cancellation fee just as well.
- **Quiet hours** from 20:00 to 08:00 in the customer's time. A reply written at 21:30 is held, and the desk offers to send it at 08:00.
- **Ten seconds to undo** a sent text.
- **Routing:** urgent words ("leak", "no heat") go to Dispatch as urgent. Booking words are tagged. Every text goes to Dispatch, to the least busy person.
- **AI rules:** short and plain. Never "guarantee", never "we will be there at" (the desk cannot know). Emergencies, gas, floods, complaints and refunds always go to a person.
- **A first reply target** of 30 business minutes, and an unanswered text goes up a priority after 60.

## Load it

```bash
INBOX_DATA_DIR=./data npm run demo
```

Stop it (Ctrl+C), then:

```bash
INBOX_DATA_DIR=./data npx tsx scripts/apply-setup.mts examples/text-desk/setup.json maya@harborbikes.example
```

Start it again with `INBOX_DATA_DIR=./data npm start`, then pretend to be a customer:

```bash
INBOX_SECRET=demo-only-secret-not-for-real-use TWILIO_AUTH_TOKEN=demo-only-text-token node scripts/simulate.mjs text "Can I move my appointment to Friday?"
```

## What you should see

| A customer texts | What lands on the desk |
|---|---|
| "Can I move my appointment to Friday?" | A ticket in Dispatch tagged "booking", with a draft from "Moving or cancelling a visit" |
| "How much is a call-out?" | A draft: "How much a visit costs: a call-out is 60 dollars and includes the first half hour..." |
| "We have a leak under the sink" | Urgent, tagged "urgent". No article covers it, so the draft is only a holding reply for a person to rewrite |
| "This is a gas emergency" | Urgent. On the website chat the AI would not answer this at all; by text there is only ever a draft |
| "STOP" | The number is opted out. No draft. Later replies are refused |

Nothing is ever texted without a person pressing Send.

## Proof

`tests/example-text-desk.test.ts` loads this file and checks each row of the table above. The shell commands were not run by the build session.
