# Three complete example desks

Each folder is a whole desk for a made-up business: settings, hours, two teams, routing rules, rules for the AI, seven articles, two saved replies, and four made-up conversations that arrive the way real ones do. Everything in them is invented.

| Folder | The made-up business | Shows |
|---|---|---|
| `shop` | Fernbank Outdoor, an online shop | Returns and delivery, a late parcel raised to high priority, a chargeback threat that goes to a person with no AI draft |
| `software` | Tallyboard, an invoicing app | Billing against technical routing, an outage marked urgent, how-to questions answered from articles |
| `service` | Brightwater Plumbing, a service business | Bookings against emergencies, a burst pipe that goes straight to a person |

## Load one

In the desk: a new account shows **Getting started**, with "Load this example". Or by command, with the server stopped:

```bash
INBOX_DATA_DIR=./data npx tsx scripts/load-example.mts shop owner@your-company.example
```

It files four made-up conversations and sends nothing. Loading the same example twice doubles nothing.

## Take the made-up conversations out again

**Getting started**, "Remove the example conversations". The made-up conversations and customers go; the articles, teams and rules stay, because by then you may have edited them. Real conversations are never touched.

## The two files

- `setup.json`: the same shape `scripts/apply-setup.mts` takes. Edit it to make your own starting desk.
- `sample.json`: saved replies, the made-up conversations, and the questions the test asks with the article each should be answered from (or `null` for "the chat should say it does not know").

## Proof

`tests/example-desks.test.ts` loads each desk into a new account and checks: the counts, each email landing with the team its rules name, a draft waiting for each email except one on the "always a person" list, the chat answering six questions from the right article or saying it does not know, nothing sent, and nothing visible from another account.
