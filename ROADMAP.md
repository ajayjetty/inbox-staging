# Roadmap: December 2026 to November 2027

Everything here is a **target**, not a promise. The owner adapts it as the build goes. Each month has a theme, outcomes a user can see, and the proof that counts as "done". The 200 tasks behind it are in `TASKS.md`. The research behind it is in `docs/STATE-OF-THE-ART.md`.

**Where it stands:** code for every theme below exists, but only version 1 is being verified, and it has not passed its gate. A month in this table is a target, and "built" does not mean "proven". `VERSIONS.md` has each version's gate and `STATUS.md` the current state.

Three promises hold in every month, each kept by a test:

1. Nothing goes to a customer without a person's yes.
2. The same message cannot go twice.
3. An opt-out is respected, and one account can never see another's data.

| Month | Theme | Outcomes a user can see (targets) | Proof for "done" |
|---|---|---|---|
| **Dec 2026** | Foundation, proven | One command starts a demo with made-up data and no key. Website chat answers from the knowledge base. Email and text arrive in one list. A drafted reply waits for a yes | Each path has a test that needs no key; `MANUAL_TEST.md` walked in a browser; wall, send-once and opt-out tests green; private backup verified |
| **Jan 2027** | The working desk | Tickets with status, owner, priority, tags, internal notes, saved replies, search, keyboard use | A test per ticket rule; a manual walk of a full day's queue on demo data |
| **Feb 2027** | Knowledge and answer quality | Articles with versions, import from files and web pages, answers that show their source, "I do not know" when the source is missing, a public help page | A fixed question set with a score kept in the repo; a test that an answer with no source is refused |
| **Mar 2027** | Hand-off and routing | Rules send a conversation to the right person, business hours, reply-time targets with warnings, a clean hand-off from AI to a person with a summary | Tests for each rule and each timer with a fake clock; a manual hand-off walk |
| **Apr 2027** | Email, done properly | Real mailbox connection, threading, attachments, signatures, bounces, one-click unsubscribe on bulk mail | Tests against a local mail catcher only; threading test set; header checks against the published sender rules |
| **May 2027** | Text and messaging channels | Consent records, plain-language stop handling, a channel plug-in shape, one more messaging channel behind it | Stop-word and free-text opt-out test set; a fake provider proves the plug-in; no real number is ever texted |
| **Jun 2027** | Actions and forms, with approval | The desk can look up an order or prepare a refund in another system and fill the business's own form, each held for a yes | Tests with a fake outside system; a filled form with a report of where each value came from |
| **Jul 2027** | Analytics over time | Honest resolution counts, repeat contacts, time to resolution, churn signals over months, topics people write about | Each chart has a test on made-up data with a known answer; every chart says whether it shows cause or only movement together |
| **Aug 2027** | Enterprise controls | Roles, single sign-on, audit export, retention rules, delete-a-person, hiding of personal data from the model | A test per control; a written security review with findings listed |
| **Sep 2027** | Platform | Public API, webhooks, an embeddable chat for any site, importers from other desks | API tests from the published description; an import of a made-up export from each source |
| **Oct 2027** | Self-hosting and scale | Docker, a real Postgres server, background jobs, backups, upgrades, more languages, accessibility | A load test with numbers written down as measured; a restore from backup; an accessibility check list walked |
| **Nov 2027** | Release 1.0 | Complete docs, worked examples for several industries, a full known-issues list, a release candidate the owner can hand-test | Every task ticked or moved to `KNOWN_ISSUES.md` with a reason; owner's yes is the only thing left before publishing |

## What is out of scope on purpose

- Inbox is never pitched as a receptionist, a missed-call service or a chatbot. Voice answering is not on this roadmap.
- No automatic sending. An "auto-send" mode may be studied (task 160) but ships off, and only the owner decides whether it ever ships.
- No hosted service in this repo. Managed hosting is a separate business decision.

## How the roadmap changes

The owner adapts it. When a month's list is done early, the next list is written from `KNOWN_ISSUES.md` and work continues. `STATUS.md` always says where the build is.
