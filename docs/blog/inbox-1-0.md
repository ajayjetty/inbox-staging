# Inbox 1.0: an open desk where a person always says yes

*Draft. Not published.*

There is a moment in every support tool's sales page where the AI "resolves" something. Look at how that word is defined. For two of the best-known products it means: after the AI's last answer, the customer did not write again. Silence.

Silence is also what a customer sounds like when they have given up.

We did not start Inbox to argue with that definition. We started it because we wanted a desk for people who are not comfortable with it: a place where a model helps and a person decides.

## One rule, enforced in one place

Nothing goes to a customer by email or text unless a signed-in person pressed Send on words they could see.

That sentence is easy to write and easy to break, so it lives in one function. Every send in the product goes through it. It asks for a yes recorded for those exact words, by that person, on that draft. A test reads the whole codebase and fails if any other file calls a mail or text carrier. Another presses Send four times at once and checks one message went. Another kills the worker half way through a send and checks the next worker does not send it again; the reply goes back to a person marked "may or may not have gone".

The website chat is the one place an answer appears without a press, and only because the visitor is on the page asking, the answer is built from the business's own published articles, and every sentence is checked against the passage it came from. An account can make that wait for a person too.

## What "open" means here

All of it is MIT, the AI included. That matters because of what else is on the shelf. The mature open-source desks are copyleft. The best-known permissive one keeps its AI agent in a folder under a commercial licence. We read those licence files; the sources are in the repository.

MIT means you can run it, change it, put your name on it, and sell what you build. We wrote down ten things someone could build.

## What it does

Website chat, email and text in one list. Tickets with teams, routing, hours and reply-time targets. A knowledge base with versions. Actions in your other systems, each proposed in words and run once on a yes. Your own PDF forms filled from the ticket. Reports that keep "the customer confirmed" apart from "the customer went quiet". Roles, two-step sign-in, single sign-on, an audit trail you can check for tampering. An API that can read, file and draft, and has no way to send. One command to try it, with made-up data and no key.

## What we have not done

This is the part most launch posts leave out, so it gets its own heading.

Nobody has used it. Not one real team. Every path that touches the outside world has been tested against a stand-in we wrote: a fake model server, a local mail catcher, a fake carrier, a local sign-in server. The first real mailbox will find something.

Nobody outside has reviewed its security. We wrote a threat model and reviewed every public address ourselves, found things, fixed some, and listed the rest as open.

The accessibility walk was done by script. No screen reader was used.

The numbers we measured were measured on one laptop.

All of that is in a file called `KNOWN_ISSUES.md`, which is long on purpose.

## Why ship it like this

Because the alternative is to polish in private until it looks finished and then learn the same things later, with less grace. A desk that claims less and proves it is more useful than one that claims more.

If you run a support team and the phrase "the AI resolved it" makes you uneasy, this was built for you. Try the demo. Break it. Tell us what the stand-ins got wrong.
