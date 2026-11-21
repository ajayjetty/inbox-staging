# Stop means stop: opt-outs as code

*Draft. Not published. Not legal advice.*

A customer texts STOP. What happens next, in most software, depends on a setting somebody chose, a job that runs later, and a list that some other part of the system may or may not read before it sends. That is how a person who said stop in March gets a text in April.

We built the opposite, and this post is about the four decisions that make it work.

## 1. The opt-out is recorded in the same step that files the message

When a text arrives, it is checked, filed in the right account and read for an opt-out, all in one database transaction. By the time the message exists on anyone's screen, the number is already blocked. There is no queue between "they said stop" and "we stopped".

## 2. People do not have to say the magic word

The rule in the United States that took effect in April 2025 says a person may revoke consent by any reasonable means, and that a sender cannot require particular keywords. It names seven words that are always a clear request: stop, quit, end, revoke, opt out, cancel, unsubscribe.

So besides those words we recognise plain requests: "please stop texting me", "don't text me again", "take me off your list", "remove my number", "leave me alone". The list is short and deliberately narrow. "Can I cancel my service booking for Friday?" is not an opt-out, and "Where does the bus stop near your shop?" is not either. We keep sixty test messages in the repository, twenty of them ordinary sentences that contain a stop word, and the build fails if any is read wrongly.

A narrow list will miss things. The fallback is a person: every message that is not caught is read by someone, and they can mark the customer as opted out with a note of how they know.

## 3. One door, and it reads the list strictly

Every outgoing message, on every channel, goes through one function. Before it sends, it reads who has opted out. If that read fails, it sends nothing. "Could not check" is never treated as "nobody has opted out".

This sounds obvious. It is also the line of code most likely to be written as `try { ... } catch { return [] }`, and an empty list means everyone gets the message. We have a test that makes the read fail and checks that nothing goes.

Because the check is at the door and not in each feature, the things built later inherit it without doing anything. A reply scheduled for tomorrow morning is checked tomorrow morning, so a customer who opts out tonight does not get it. A copy on an email to someone who unsubscribed is left off, and the sender is told. A new messaging channel written as a plug-in gets opt-outs for free, because the plug-in sits below the door.

## 4. Only the customer can undo it

A customer who texts START is opted back in, and a new record is written with their word and the time. Nobody on the team can do that for them. There is no button for it, and no address on the server that would do it if someone wrote their own button. Staff can always opt a customer out. They can never opt one in.

## The one message that may follow a stop

The rule allows one confirmation text. We send none by default. If a business wants one, a person writes it and approves those exact words, once. That approval is a standing yes for that text and nothing else: the door checks the words match, that it is going by text, and that it answers an actual stop request. The send-once ledger keeps it to one per request. Change a word and the approval is cleared.

## Email gets the same treatment

Every outgoing email carries the two headers for one-click unsubscribe, so a mail program can opt the reader out with a single request and no page in between. The link is signed, so it can only opt out the address it was made for. A reply that just says "unsubscribe" works too, and so does a spam complaint reported by the mail service.

## What we have not shown

All of this runs against a fake carrier and a local mail catcher. It has not been run against a real carrier, and no lawyer has reviewed it. The lists are English only. The rule described is the United States one; we did not research others. Part of that rule was delayed and more changes are proposed, so the details may move.

The code is in `src/server/optOuts.ts`, `src/server/texting.ts` and `src/server/sendDoor.ts`. The sixty messages are in `tests/optout-set.json`. Add the one we got wrong.
