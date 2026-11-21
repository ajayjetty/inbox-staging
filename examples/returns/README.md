# Example: a returns desk

A made-up shop's returns desk. It shows the three things June of the roadmap added, working together:

1. **Look up an order** in the shop's own system, after a yes.
2. **Refund** it, after a yes, once, with a limit.
3. **Fill the shop's own returns form** from the ticket, with no AI call, and attach it to a reply that waits for a yes.

## What is in this folder

| File | What it is |
|---|---|
| `setup.json` | Returns team and routing, AI rules, a "Refund method" customer field, a refund limit of 150 a time and 20 a day, and the returns form with its blanks linked |
| `returns-form.pdf` | A made-up PDF form with nine blanks. `make-form.mjs` makes it |
| `order-system.mjs` | A made-up order system with three orders, to try the actions against on your own machine |

## Try it on your own machine

The desk refuses to call an address on a private network, which includes your own machine. For this example only, one setting lifts that. **Never set it on a real install.**

Terminal 1, the made-up order system:

```bash
node examples/returns/order-system.mjs
```

Terminal 2, the desk with data kept on disk:

```bash
INBOX_DATA_DIR=./data INBOX_TEST_PRIVATE_TARGETS=yes npm run demo
```

Stop the desk (Ctrl+C), load the example, and start it again:

```bash
INBOX_DATA_DIR=./data npx tsx scripts/apply-setup.mts examples/returns/setup.json maya@harborbikes.example
```

```bash
INBOX_DATA_DIR=./data INBOX_TEST_PRIVATE_TARGETS=yes npm start
```

On the Setup tab, under "Your order system", enter `http://localhost:4200` and the secret `a-shared-secret-of-16-plus`, and press Save.

## Walk through it

1. Pretend to be a customer: `INBOX_SECRET=demo-only-secret-not-for-real-use node scripts/simulate.mjs email "Hello, I would like to return order 5512. The helmet is too small."`
2. Open the new ticket. It is in the Returns team, tagged "return". A box says **Suggested: Look up order 5512 in your order system. Nothing is changed there.** Press **Approve and run**. The box now reads: Order 5512: delivered, total 89.00 USD, placed 2027-01-04. Items: 1 x Helmet.
3. Press **Fill a form**. Type the refund amount, the reason, and whether the item is unused. A new draft appears with the form attached, and a line says which blanks were filled and from where, and which were left blank and why ("Refund to" is blank until you set the customer's refund method).
4. Read the draft. Press **Send this reply**. The form goes with it. In the demo that means the Sent tab; nothing leaves your machine.
5. When the helmet is back, press **Action**, choose "Refund an order", and give 5512, 89 and a reason. Read the proposal. Press **Approve and run**. Terminal 1 prints the refund. Press it twice, or propose the same refund again: it is refused, and the order system has one refund.
6. Try a refund of 200: it is refused before it is even proposed, because it is over the limit of 150.

## What your real order system has to offer

Three addresses, each checked against a signature. `order-system.mjs` is about 40 lines and shows all of them. `docs/actions.md` has the details.

## Proof

`tests/example-returns.test.ts` loads `setup.json` and walks steps 2 to 6 against a fake order system. The shell commands above were not run by the build session.
