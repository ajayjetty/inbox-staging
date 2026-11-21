# Use case: a warranty claims team

An enterprise-side example. The company is made up; no figure here is a measurement.

## The situation

A maker of power tools has a warranty team of a dozen people. Every claim arrives as an email, usually with a photo and half the facts. To process one, an agent has to find the customer's purchase in the order system, check the date against the warranty period, fill in the company's own claim form, send it to the customer to sign, and then either authorise a repair or a refund. Each step is in a different system. The form is retyped by hand, and the same serial number is typed three times.

The company's auditors care about two things: that no refund goes out without a named person approving it, and that the claim form on file says what the systems said.

## How the desk is set up

| Need | Setting |
|---|---|
| Claims in one queue | Mailbox connected; a routing rule sends "warranty", "claim", "broke", "stopped working" to the Warranty team, in turn |
| Purchase facts | The order system connected through the three addresses in `docs/actions.md` |
| A check before any payout | Refund limit per action; anything larger cannot be proposed on the desk at all and goes through finance |
| The company's own form | The claim form uploaded once, its blanks linked once: name, email, order number and order date from the lookup, serial number and fault typed by the agent, today's date |
| Extending a warranty | A custom action that calls the company's own warranty system |
| Wording legal has ruled out | "Never say": "we accept liability", "guaranteed replacement". "Always a person": "injury", "fire", "lawyer" |
| Records for the auditors | The audit trail: who proposed, who approved, what the other system answered, which form values came from where |

## One claim, start to finish

1. An email arrives: "My drill stopped after two months, order 77120." It lands in Warranty, assigned in turn. A box on the ticket says **Suggested: Look up order 77120 in your order system. Nothing is changed there.**
2. The agent approves it. The ticket shows the order, its date and its items.
3. The agent presses **Fill a form** and types the serial number and the fault. A draft appears with the claim form attached. The desk lists what it filled and from where: the name and email from the customer on file, the order number and date from the lookup. It lists what it left blank: the tick box for "used for trade", because nobody said.
4. The agent reads the draft and sends it. The form goes to the customer to sign.
5. When the signed form is back, the agent proposes the refund. The proposal says the sum, the order and the reason. The agent approves it. The order system's own reference is written on the ticket.
6. A colleague opens the same ticket and presses approve on the same proposal by mistake. It is refused: already done.

## Why this shape suits auditors

- **A named person approved each thing that left**, and the record is written in the same step, not by a later job.
- **The form's values are copied, not written by a model.** For each blank the trail says where the value came from. A model draft may word the covering email; it does not touch the form.
- **A refund cannot be paid twice from the desk.** The proposal runs once, and the key it carries lets the order system refuse a copy even after a timeout.
- **Limits are enforced where the action is proposed**, not by a policy document.

## What is missing for this team today

- **No connector to any named order or finance system.** Someone has to put the three addresses in front of theirs. That is a small program, but it is theirs to write and to secure.
- **PDF forms with real blanks only.** Word claim forms are not supported. A signed form coming back is just an attachment; the desk does not read it or check the signature.
- **No roles.** Today every person on an account can approve a refund up to the limit. Separate approvers, or two-person approval for large sums, are not built (roadmap, August).
- **No single sign-on, no retention rules, no tamper check on the audit trail** yet (August).
- **No reports** on claims, sums or time to resolve (July).
- Nothing here has been run against a real order system or a real model.

Treat this as a design to try on made-up claims with the example in `examples/returns/`, not as something to move a claims team onto today.
