# Changelog

> **Superseded on 2026-11-21.** This was written before the quality standard and the version plan. Its task counts and the words "release candidate" claim more than has been verified. Only version 1 is being verified and it has not passed its gate. Read `VERSIONS.md` and `QUALITY-AUDIT.md` instead.

Inbox has not been published. This file records what each stretch of the build added, in the order of the roadmap. The roadmap's months are targets on a plan; the work itself was done by a build session over a much shorter time, and every entry points at the tests that hold it. Nothing here has been used by a real team.

## On the `v2` branch, 2026-12-04 (not published; the hand-test build `main` has none of this)

Found by breaking each rule on purpose and by reading the code; each fix has a test that fails without it. Measured results are in `METRICS.md`.

- Fixed: someone erased after opting out could not opt back in. START now lifts the mark left by the erasure; the mark is closed, not deleted.
- Fixed: a reply could go twice if the customer wrote again while a first try was unresolved; a reply that went just before the server stopped stayed "scheduled" and never showed in the thread; a mail server that took the copies but refused the customer was reported as sent.
- Changed: the model reads which order a customer names, where a word pattern did; an address is marked as bounced only by the standard fields of a failure report, never by its wording.
- Fixed: in an email answered between or below quoted lines, the answers were hidden from the model, and so was a request to stop in them.
- Fixed: a right answer could be refused because the pieces of words like "doesn't" were counted as words the articles do not have.
- Fixed: changing a customer's email or phone made their old address contactable again after an opt-out, and carried an old bounce to the new address.
- Fixed: the purge of an erased person also removed the send-once records of replies sent to them after they wrote in again.
- Security: a person with a lower role could read the staff list, audit trail, API key list and customer exports by writing the address in another letter case, or the customer's number another way.
- Security: starting the two-step sign-in setup again switched it off without a code.
- Fixed: a request to stop that came through the public API was not recorded as an opt-out.
- Fixed: a person who had been switched off was still given tickets.
- Fixed: a routing rule with a channel or email domain the desk did not recognise was saved without it, and so matched every ticket.
- Fixed: after an alert about a ticket's first-reply target, staff were never told about its resolve target.
- Fixed: importing a Markdown article removed underscores from email addresses and file names.
- Fixed: imported messages with no date were left out without being listed.
- Fixed: a customer date field accepted days that do not exist, such as 31 February.
- Security: the private-network check missed some private addresses written in IPv6.
- Security: card numbers were taken out of messages but kept in alerts, subjects, notes, the audit trail and other places, and sent to webhooks in full. They are now taken out where a message comes in.
- Fixed: a webhook could not be switched off.
- Fixed: a background job that stopped the server was tried again for ever.
- Fixed: restoring an older backup now applies the same updates to its rows as an upgrade.
- Fixed: merging a ticket still waiting for an answer into a solved one left the question unseen in a solved ticket.
- Fixed: a tag lost its letters outside the English alphabet ("Café" became "caf"), and a tag written only in such letters was refused.
- Fixed: an article longer than 200,000 characters lost its end without a word when saved in the desk or imported.
- Changed (orchestrator's decision, 2026-12-08): the check of an AI answer no longer refuses a sentence by counting its words. The judging model decides what each sentence means and which passage says it, and it is now shown the customer's question. Code still refuses any figure that is in no article, or in an article the sentence does not name.

## V1 quality work (not published, gate not passed)

- Fixed: the desk page did not start after a dead-code cleanup. A build check now holds browser imports.
- Fixed: a failed or stuck model showed a visitor an error. It now goes to a person, with a stated reason.
- Fixed: the conversation list structure for screen readers, and keyboard reach of sideways-scrolling tables on a phone.
- Changed by the owner's rulings: chat waits for a person by default; erase hides first and purges after a visible hold; no per-account daily cap; meaning is read by the model, with exact opt-out keywords as the exception.
- Fixed after the first real-model run: a leading "No" was counted as a second negative; replies have room for thinking; a stand-in suggestion is never shown as the model's.
- Docs: README rebuilt around proven facts, with issue and pull request templates.
- Added: CI on both databases with a history-wide secret scan and an automated accessibility check; per-package licence notices.

## 1.0.0, release candidate 1 (not published)

Everything below, taken together. See `docs/release/1.0-rc.md` for the one-page summary and what is left for the owner.

### Release (roadmap: November 2027)

- Three complete example desks (shop, software, service business), each loaded and questioned by a test.
- A first-run guide for an empty account, and removing example data again.
- A documentation site that builds locally from the repository's own Markdown (`npm run docs`).
- A licence check of every installed package (no copyleft), with the secret and name scans, as a test.
- Fixed: a subject on the "always a person" list still got an AI draft on email and text. It now gets none on any channel.

### Self-hosting and scale (roadmap: October 2027)

- The same code on a Postgres server (`DATABASE_URL`); the whole suite passes against Postgres 17 as an ordinary role.
- Database migrations in numbered steps; a database from the first commit upgrades to the shape of a new one.
- A job queue in the database, so more than one process can share background work; a send interrupted half way is not sent twice.
- Backup and restore that work for both databases, and move a desk between them.
- A health address, key-protected metrics, and logs scrubbed of personal data.
- The desk's labels in English or Spanish; the customer's language guessed; translated drafts for a person to approve.
- An accessibility walk with sixteen findings, seven fixed; a phone-sized layout.
- A load test with every number written down. It found the desk's list taking 2.8 seconds at 2,000 tickets; indexes took it to 70 ms.
- Docker and compose files, and a one-click deploy file. **Not run**: there was no Docker on the build machine.

### Platform (roadmap: September 2027)

- A public API with keys per account, described in OpenAPI, with a JavaScript client. It cannot send to a customer.
- A tool server so another AI app can read and leave drafts.
- Chat script options, the chat as a plain page with no script, and a signed token for signed-in visitors.
- Importers for three export shapes and mailbox files.
- A channel plug-in loaded at start; an example channel in one 74-line file.

### Enterprise controls (roadmap: August 2027)

- Roles with one rule table, two-step sign-in, single sign-on, session rules.
- An audit trail chained by hash, retention, export and deletion of one person, removal of card and ID numbers.
- A threat model and a review of every public address, with findings and fixes.

### Analytics (roadmap: July 2027)

- Honest resolution counts, reply and resolve times, repeat contacts, an event export, labelled charts, model cost, review by sample, and four analysis notebooks that recover ten planted effects.

### Actions and forms (roadmap: June 2027)

- Actions proposed in words and run once on a person's approval; a connector; webhooks; custom fields; limits.
- A business's own PDF form filled from the ticket with no model call.

### Text and messaging (roadmap: May 2027)

- Consent records, stop and start handling, quiet hours, message sizes, delivery reports, pictures; a channel plug-in shape with a second channel behind it.

### Email (roadmap: April 2027)

- A connected mailbox, threading, safe formatted view, attachments, signatures, bounces, one-click unsubscribe, an acknowledgement on a standing approval, send later and undo.

### Hand-off and routing (roadmap: March 2027)

- Teams, routing rules, business hours, reply-time targets with warnings and escalation, hand-off from the AI to a person with a summary.

### Knowledge and answer quality (roadmap: February 2027)

- Articles with versions, import from files and web pages, answers that name their source and are checked against it, "I do not know" otherwise, a public help page, a scored question set.

### The working desk (roadmap: January 2027)

- Tickets with status, owner, priority, tags, internal notes, saved replies, search, merges with undo, snooze, keyboard use.

### Foundation (roadmap: December 2026)

- One command starts a demo with made-up data and no key. Website chat, email and text in one list. A drafted reply waits for a yes. The wall between accounts, send-once and opt-out, each held by a test.

## After release candidate 1 (not published)

- In-page dialogs and spoken notices in place of every browser pop-up box.
- Fixed: the idle time-out counted the desk's own background refreshes as use, so a desk left open was never signed out. A warning now comes before the session ends.
- New messages are announced once to screen readers. Single-key shortcuts can be switched off.
- **Changed for anyone forwarding mail in:** a post to the inbound mail addresses must now carry `x-inbox-time`, and the signature covers the time and the body. A post more than five minutes old is refused.
- A visitor key must be 16 to 64 characters with at least six different ones.
- API keys: a `draft_only` kind that cannot change what customers are told, end dates, and a list of what each key wrote.
- "Try a question" on the Knowledge page: what the chat would say right now, and why.
- The answer check catches a sentence that says the opposite of the article with the same words.
- Search: an account's own word list ("item, helmet"), and filler words left out of scoring. 32 of 40 on the question set, 0 wrong.

## Not done

- Task 173: Docker has not been run.
- Task 191: the manual test has not been walked on a second machine.
- Task 196: no maintainer has been named.

`KNOWN_ISSUES.md` has the rest.
