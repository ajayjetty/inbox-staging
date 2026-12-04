# Actions, your own actions, and forms

How the desk does things in other systems, how to add your own action, and how form filling works. The rule is the same as for messages: **nothing leaves without a person's yes.**

## How an action works

1. **Proposed.** An action is first written down as a proposal: which action, which inputs, and one sentence saying exactly what will happen. "Refund 25.50 on order 5512. Reason: Helmet arrived damaged. This is done in your order system and cannot be undone from here." Nothing has run.
2. **Approved.** A signed-in person presses **Approve and run** on that proposal.
3. **Run once.** The proposal runs exactly as written. A second click, or a second person, finds it already running or done. The result is written on the ticket in the other system's own words.

A model may propose an action. When a customer names an order ("where is my order 5512?") and an order system is connected, the desk proposes looking it up. It is marked "Suggested" and does nothing until a person approves it. A model can never approve or run one; there is no address on the server that runs an action except approving a proposal.

Even a read-only action needs a yes, because it sends a customer's details to another system.

## The built-in actions

| Action | Inputs | Changes anything? |
|---|---|---|
| Look up an order | Order number | No |
| Refund an order | Order number, amount, reason | Yes, in your order system |
| Change contact details | New email, phone, address (any of them) | Yes, on the desk and in your order system |

**After a change of email or phone, the record of agreement stays with the old address.** A new address has agreed to nothing yet. Someone who asked not to be contacted stays opted out at the old address and the new one.

## Limits

On the Setup tab the account owner can set, per action, the largest sum and the most runs a day. A sum over the limit cannot even be proposed. The count per day is checked again at the moment of the yes, so a queue of proposals cannot slip past it.

## Connecting your order system

Inbox does not ship connectors to particular shops or billing systems. It speaks one small interface, and your system (or a small program in front of it) answers three addresses under a base address you set:

| Request | Answer |
|---|---|
| `GET {base}/orders/{number}` | `{ "number", "status", "total", "currency", "placedAt", "items": [{ "name", "quantity" }], "email" }`, or 404 |
| `POST {base}/refunds` with `{ "order", "amount", "reason", "idempotencyKey" }` | `{ "id", "status" }` |
| `POST {base}/contacts` with `{ "match": { "email", "phone" }, "set": { "email", "phone", "address" } }` | `{ "ok": true }` |

Rules of the road:

- **Every request is signed.** Two headers: `x-inbox-time` (milliseconds) and `x-inbox-signature`, the HMAC-SHA256 (hex) of `time + "." + body` with the secret you set. Check the signature, and refuse a time more than a few minutes old so a recorded request cannot be replayed.
- **A refund carries an `idempotencyKey`.** It is the same for the same refund on the same ticket. If you see a key again, answer with the first refund and do not refund twice. This is what keeps a retry after a timeout from paying out twice.
- **Say no with a 4xx and a `message`.** The desk shows your message to the person: "It was not done: this order was already refunded in full."
- **A 5xx or no answer** is shown as "the other system did not answer, so this may or may not have been done. Check there before trying again." The desk never retries by itself.
- **The address must be on the public internet, over http or https.** The desk refuses to call a private network address.

`examples/returns/order-system.mjs` is a working example of all three in about 40 lines.

## Adding your own action

Give the desk a name, a label, a list of inputs and an address. When a person approves a proposal for it, the desk POSTs:

```json
{ "action": "extend_warranty", "input": { "serial": "HB-7781", "months": 12 },
  "ticket": 41, "customer": { "name": "...", "email": "...", "phone": "..." }, "idempotencyKey": "..." }
```

signed the same way. Answer `{ "ok": true, "message": "Warranty for HB-7781 extended by 12 months." }` and the message is shown on the ticket. Answer a 4xx with a message to say no.

Today a custom action is added through the API (`POST /api/desk/custom-actions`); there is no form for it on the Setup tab yet. It is signed with the same secret as the order system.

## Being told when things happen (webhooks)

Add an address and a secret under the order system settings. The desk POSTs a signed JSON body when a ticket is created, a message arrives, a reply is sent, or an action is done:

```json
{ "event": "reply.sent", "at": "2027-06-03T10:15:00.000Z", "data": { "ticket": 41, "channel": "email", "by": 3, "body": "..." } }
```

A webhook is told about things. It cannot make the desk do anything. A call that fails is logged with its reason and is not retried; the last few results show on the Setup tab.

## Customer fields

Define your own fields on the Setup tab: text, number, date or a list of choices. Values are checked when they are set. A field can be used:

- in a saved reply, as `{{field_plan}}`;
- as the source of a blank in a form.

## Forms

For a returns form, a warranty claim, a change of address form: anything your business already has as a PDF with fillable blanks.

1. **Upload it once** (Setup tab). The desk reads its blanks: text boxes, tick boxes, drop-down choices.
2. **Link each blank once** to where its value comes from: the customer's name, email, phone or address; a customer field; the ticket number; today's date; the order looked up on the ticket; your business name; or "typed by a person each time".
3. **On a ticket, press "Fill a form".** Type the few values that are typed each time. The desk makes a new draft reply with the filled form attached and tells you, blank by blank, what it filled and from where, and what it left blank and why.
4. **Read it and press Send.** Until then nothing has gone.

What it will not do:

- **It never calls the AI.** Every value is copied from a named place. The customer's own guesses in a message ("order 5500 or so, about 90 dollars") are not facts and are not used.
- **It never guesses.** A blank with nothing on file stays blank and is listed.
- **An order is only a fact after a person approved looking it up** on that ticket.
- **A value that does not fit is left out and said:** "probably" in a tick box; a choice that is not one of the form's choices; a letter the form's font cannot write.
- **Your uploaded form is never changed.** Each fill works on a copy.

Limits today: PDF forms with real form fields only. A scanned form, or one made only to be printed, has no blanks and is refused. Word forms are not supported (see `KNOWN_ISSUES.md`). A form goes on an email reply only.

## A worked example

`examples/returns/` puts all of this together: an order lookup, the shop's own returns form filled from the ticket, and a refund with a limit, against a made-up order system you can run.
