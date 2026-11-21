# The same email cannot go twice: how the send-once ledger works

*Draft. Not published.*

Every support desk has sent a customer the same reply twice. Someone double clicked. A page hung, so they pressed the button again. Two people answered the same ticket. A job retried after a timeout that was not really a timeout. The customer gets two identical emails, or worse, two texts, and the desk looks careless.

Inbox treats this as something to make impossible in the database, not something to ask people to be careful about. This is how.

## A claim before the send

Before a message is handed to a mail or text carrier, one row is written to a table called `sent_messages`. The row has a key, and the key is a hash of five things:

1. the account;
2. the channel (email, text, web chat);
3. who it is for;
4. the words, with case and spacing evened out;
5. the customer message it answers.

The key column is unique. The row is written with "insert, and do nothing if the key is already there". Only the request that actually inserted the row holds the claim, and only the request with the claim may call the carrier.

So when four clicks land in the same instant, four requests try to insert the same key. The database lets one in. The other three find the key taken and stop. We have a test that fires four at once and counts one call to the carrier.

## Why the fifth part is there

An earlier version of this ledger, in the engine Inbox grew out of, keyed on the first four parts only. That meant the same words could never go to the same person twice, ever. For a desk that is too strict: "Thanks, glad that helped!" is a perfectly good thing to say to the same customer in March and again in June.

Adding the customer message being answered fixes it. The same words cannot go twice in answer to the same message. Once the customer writes again, there is a new message to answer and the words are free again.

## What happens after the claim

There are four outcomes, and each is handled differently on purpose.

**The carrier accepts.** The row is marked sent, with the carrier's own id for the message.

**The carrier refuses** (a bad address, say). A refusal is the one outcome that proves nothing went. The row is marked refused, and the same message may be claimed again after the problem is fixed. After ten refusals it stops trying and says so.

**The carrier does not answer** (a timeout, a dropped connection). This is the dangerous one, because the message may or may not have gone. The claim stays where it is. The message is **not** sent again by itself, and a second press of Send is told: an earlier try got no answer, so it may or may not have gone; change the wording to send it afresh. We would rather make a person look than risk the duplicate.

**The claim cannot be written at all** (the database is unreachable). Nothing is sent. "Could not check" is never treated as "has not been sent".

## Two people, one ticket

The ledger stops the same words going twice. It does not stop two colleagues sending two different replies to the same customer message. For that there is a second, smaller claim: one row per customer message, held by the first person to press Send. The second person is told who is already replying and nothing goes, unless they read that and choose "Send anyway".

## Scheduled sends and undo

A reply can wait: an undo window of a few seconds, or "send at" a chosen time. The yes is recorded when the person presses Send, and the reply sits as "scheduled". When its time comes it goes through the same door, the same opt-out check and the same ledger as any other. If the customer opted out in the meantime, it does not go and staff are told.

## What the ledger does not do

- It does not know what a carrier did after accepting a message. "Sent" means accepted by the carrier.
- It cannot see a message sent from somewhere else, such as a reply typed straight into a mail program.
- It compares words exactly, after evening out case and spacing. A reply reworded by one character is a different message. That is deliberate: it is how a person overrides it.
- It has been tested with a fake carrier and a local mail server. It has not yet been run against a real carrier's timeouts.

## Where to read it

`src/server/sendLedger.ts` is about a hundred lines. `tests/send-once.test.ts` has the four-clicks test, the no-answer test and the refusal test. If you find a way to get two identical messages out, that is a bug we want to hear about.
