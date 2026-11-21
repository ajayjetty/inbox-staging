# Use case: a family-run shop answering order questions

A consumer-side example, on made-up data. You can follow it in the demo (`npm run demo`), which loads a bike shop called Harbor Bikes.

## The situation

Two people run a shop. Customers ask the same things all week: when are you open, can I return this, do you ship, how long does a service take. The questions arrive in three places: the chat on the shop's website, the shop's email, and texts to the shop's number. Nobody is at a desk all day.

## What they set up

1. **Five short articles**: opening hours, returns, shipping, repairs, warranty. Written once, in the Knowledge tab.
2. **The chat script** on their website (one line, from the Setup tab).
3. **Their support email forwarded** to the shop's Inbox address.
4. **Their text line** pointed at Inbox.

## What a day looks like

| What happens | What Inbox does | What a person does |
|---|---|---|
| A visitor asks the chat "Can I return a helmet?" at 9pm | Answers from the Returns article | Nothing |
| A visitor asks "Do you sell electric scooters?" | Says it does not know and that a person will reply; tags the chat "Needs a person" | Replies the next morning from the ticket. The answer appears in the visitor's chat |
| An email: "I bought a helmet last week and it is too small" | Files it and drafts a reply from the Returns article | Reads the draft, presses Send |
| A text: "do you ship a complete bike to my home?" | Drafts "We do not ship complete bikes..." from the Shipping article | Adds a friendly line, presses Send |
| A text: "STOP" | Records the opt-out. Later replies to that number are refused | Nothing |
| The same customer emails and texts about one order | Two tickets, one per channel | Merges the two customers so both tickets sit on one page |

## What they do not have to trust

- The shop never has to trust the AI with an email or a text. Every one waits for a person.
- The chat cannot make things up about the shop: it only repeats published articles, and says so when it does not know.
- A double click cannot send the same message twice.

## What it does not do for them today

No order lookup (the desk does not know what a customer bought), no refunds, no opening-hours auto-reply, no phone app, and no real email or text carrier has been tried yet. See `KNOWN_ISSUES.md`.

## What it costs to run

The software is free. With no model key it runs on the stand-in model, which repeats article text word for word. With their own model key they pay their model vendor for what they use; there is no charge per resolved conversation. We have not measured the model cost per conversation yet (roadmap task 136), so no figure is given here.
