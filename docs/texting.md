# Texting customers lawfully

**This is not legal advice.** It describes what Inbox does and links to the published rules it follows. The rules described are for the United States; other countries have their own, which were not researched (see `docs/STATE-OF-THE-ART.md`, section 4). Ask a lawyer before you text customers.

## The short version

1. Inbox only texts a person who texted you first. There is no way to start a text conversation from the desk, and no way to text a list.
2. Every text waits for a person's yes.
3. "Stop", in any reasonable words, is honoured at once.
4. Only the customer can opt back in.
5. Texts are held during quiet hours in the customer's own time.

## The rule Inbox follows for opting out

The United States rule on revoking consent took effect on 11 April 2025 ([Federal Register](https://www.govinfo.gov/content/pkg/FR-2024-03-05/html/2024-04587.htm)). As summarised by law firms that follow it ([Carlton Fields](https://www.carltonfields.com/insights/publications/2025/mastering-the-new-tcpa-opt-out-regulations), [Nixon Peabody](https://nixonpeabody.com/insights/alerts/2025/04/11/fcc-partially-delays-new-tcpa-consent-revocation-rules)):

- a person can revoke consent by any reasonable means, and a sender cannot insist on set keywords;
- the words stop, quit, end, revoke, opt out, cancel and unsubscribe are named as clear requests;
- the request must be honoured within a reasonable time, at most 10 business days;
- one confirmation text is allowed;
- part of the rule (one request covering all of a sender's message types) was delayed, and more changes are proposed, so check the current order.

What Inbox does with that:

| The rule | What Inbox does | Where |
|---|---|---|
| Any reasonable means | Besides the seven words, a list of plain requests is recognised: "please stop texting me", "don't text me", "take me off your list", "remove my number", "no more texts", "leave me alone" and others | `src/server/optOuts.ts`; 60 test messages in `tests/optout-set.json` |
| Within a reasonable time | At once. The number is blocked in the same step that files the message, before any person sees it | `tests/texting.test.ts` |
| A request the list misses | It still reaches a person, who can mark the customer as opted out, with a note of how they know | Customer page, "Mark as opted out" |
| One confirmation | Off by default. If you write a confirmation and approve its exact words, it is sent once per stop request. Otherwise the request is honoured in silence | Setup, "Texting rules" |
| A read failure | If the opt-out list cannot be read, nothing is sent. It is never treated as "nobody has opted out" | `src/server/sendDoor.ts` |

The list of plain requests is short and English only. It will miss some. It is narrow on purpose, so that "Can I cancel my service booking?" is not read as an opt-out. A person reads every message that is not caught.

## A record of agreement

Inbox keeps a record, per person and channel, of how they agreed to be contacted: when, and in what words. A person who texts you first gets one automatically ("They wrote to us first on this channel", with their first message). The send door refuses a text to a number with no such record.

When someone asks to stop, the record is ended and says how. If they later text START (or UNSTOP, SUBSCRIBE, OPT IN, RESUME), a new record is written with that word. **Nobody on your team can opt a customer back in.** The screen has no such button and the server has no such address.

This record is for texts that answer a customer. If you want to send marketing texts, that needs a different kind of written consent, and Inbox has no path for it.

## Quiet hours

Set a start and an end on the Setup tab, for example 21:00 to 08:00. A text is held between those times **in the customer's time zone**. If the customer's zone is not known, the account's zone is used. The desk tells you when the quiet time ends and offers to send it then. A scheduled text is checked again when its time comes.

Inbox does not work out a customer's time zone from their phone number. Set it on the customer when you know it.

## Length

A text is cut into parts by the phone network: 160 plain characters in one part, 153 per part when there are several. One character outside the basic set, such as an emoji, a curly quote or most accented capitals, drops that to 70 (67). The reply box shows the count as you type. The door refuses a text of more than 10 parts.

## Pictures

A customer's pictures are linked, not downloaded, and only from the carrier's own address. A reply can carry up to three pictures (JPEG, PNG or GIF, under 1 MB each). The carrier fetches each from a signed link that works for one hour.

## Delivery

Each sent text shows Sent, Delivered, Read or Not delivered, from the carrier's reports. A failure flags the ticket and alerts staff, with the carrier's reason.

## Phone numbers

Numbers are stored in one international spelling, so the same line always matches itself. A number typed without a country code is read as a number in `INBOX_DEFAULT_COUNTRY` (two letters, default US).

## Other messaging channels

A channel plug-in gets all of the above without doing anything: the record of agreement, opt-out and opt-in words, quiet hours, the yes, send-once and the audit trail sit above the plug-in. The WhatsApp plug-in also holds that provider's rule that a free reply may only go within 24 hours of the customer's last message. It was written from the provider's published request shapes and tested against a fake provider only; check the provider's current documentation and policies before using it.

## Before you switch on real sending

- Register your number and your use with your carrier. In the United States, carriers require registration for business texting; an unregistered number may be filtered. Inbox does not do this for you.
- Tell customers, where they give you their number, that you will text them and how to stop.
- Set quiet hours.
- Decide whether you want the stop confirmation, and write it without any promotion in it.
- Real sending needs `INBOX_LIVE_SEND=yes` and your carrier keys. **It has never been run against a real carrier** (see `KNOWN_ISSUES.md`).
