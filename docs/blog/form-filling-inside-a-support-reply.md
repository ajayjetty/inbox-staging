# Form filling inside a support reply

*Draft. Not published.*

A surprising amount of customer service is forms. A return needs the returns form. A warranty claim needs the claim form. A change of address needs the change of address form. The customer wrote two lines; somebody now copies their name, their email, their order number and today's date into nine blanks, attaches the file and sends it back.

This is exactly the kind of work people now reach for an AI model to do. We built it without one, on purpose. Here is why, and how it works.

## Why not let the model fill the form

A language model is good at reading a messy email and producing a plausible form. Plausible is the problem. A form is a record. If the order number in blank three is one the model inferred from "order 5500 or so", the form on file now says something no system ever said, and nobody can tell by looking at it.

A covering email can be reworded by a person in two seconds. A wrong order number in a signed claim form is a different kind of mistake.

So in Inbox the model may draft the words of the reply. It does not touch the form.

## How it works instead

**The business uploads its own PDF form, once.** The desk reads the blanks: text boxes, tick boxes, drop-down choices.

**The business says, once, where each blank comes from.** There is a fixed list of places: the customer's name, email, phone and address on file; any customer field the business has defined; the ticket number; today's date; the order that was looked up on the ticket; the business's name; or "typed by a person each time".

**On a ticket, one button fills it.** Each value is copied from its place. There is no model call at all; we have a test that puts a model server in the way and checks it is never asked.

**Every value has a source, and the desk says it.** After filling, the person sees a list: *Full name, from the customer's name on file. Order number, from the order looked up on this ticket. Refund amount, typed by Maya.* The same list goes in the audit trail.

**A blank with nothing on file stays blank and is listed.** *Refund to: nothing on file for the customer field "Refund method".* The person can fix the gap, or send the form with that blank for the customer to fill in.

**The filled form is attached to a draft.** The draft waits for a person's yes like every other message.

## The cases that matter

Three small rules carry most of the weight.

*An order is a fact only after a person approved looking it up.* When a customer names an order, the desk proposes a lookup in the business's order system. Until a person approves that and the system answers, the order number is just something a customer typed, and the form leaves it blank.

*A value that does not fit is left out and said.* "Probably" in a tick box is neither yes nor no. A refund method that is not one of the form's choices is not forced in. A letter the form's font cannot draw is reported by name.

*The uploaded form is never changed.* Every fill works on a copy, so one customer's details cannot end up in the next customer's form.

## What it costs

It is less clever. The desk will not read "I bought it around the fourth" and write a date. It will not work out that "the blue one" is item two on the order. Somebody types those. In exchange, every character in the form came from a place with a name, and you can show that to an auditor.

It only takes PDF forms that have real blanks. A scan, or a document made to be printed and filled by hand, has nothing to fill, and we say so when you upload it. Word forms are not supported yet.

## What we have not shown

This runs in tests against a form we built ourselves and a made-up order system. We have not tried it on a pile of real-world forms, which are often worse made than ours: blanks with unhelpful names like "Text12", fonts that cannot draw accented letters, tick boxes that are really text boxes. We expect to find things. The example is in `examples/returns/`; try it on your own form and tell us what breaks.
