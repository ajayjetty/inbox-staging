# STATUS

Last updated: 2026-11-21

Inbox (working name) is an open-source (MIT) AI customer service desk: website chat, email and text in one list; the model drafts; a person sends. This file lets another person or AI continue from this repo alone. Private backup: `ajayjetty/inbox-staging` (checked PRIVATE). Nothing public exists; publishing is the owner's yes.

## How to run it

```bash
npm install
npm run demo        # http://localhost:4100, sign-in details are printed; no keys needed
npm test            # 137 tests, no key, no network, 2 workers at most
npm run typecheck
npm run scan        # secrets, real-looking contact details, banned words
```

Stop the demo with Ctrl+C.

## Done

- Step 1: `docs/STATE-OF-THE-ART.md` (sourced, with the gap list and the library section), `ROADMAP.md` (Dec 2026 to Nov 2027), `TASKS.md` (200 tasks).
- December tasks 1 to 24: all ticked. See "Proven" for what the proof is.
- January tasks 25 to 31 and 34: ticket status with rules, assignment with mine and unassigned views, priority and due date, tags, internal notes, saved replies with fill-in fields, search, reopen on reply.
- January tasks 32, 33, 35, 37, 38, 39: customer page across channels, merge customers and merge tickets with undo, collision guard (who else is looking; two people cannot both answer the same message without a warning), snooze, thread summary, junk. Proof: `tests/customers-workflow.test.ts`.
- January tasks 36, 40, 41, 42: keyboard use for the whole queue (walked by hand with no mouse, see `MANUAL_TEST.md` 24 to 27), `docs/a-day-on-the-desk.md` with two screenshots, `docs/use-cases/shop.md`, `docs/blog/why-nothing-leaves-without-a-yes.md`. **January is complete.**
- February tasks 43, 44, 45, 46, 48, 49, 53: article versions with restore; import from Markdown, text and PDF files and from a web page (private addresses refused); word search done in Postgres with English stemming; every answer and draft carries its article and passage; a model answer the articles do not back is refused in code (chat) or flagged sentence by sentence (drafts); public help page of live articles. Proof: `tests/knowledge.test.ts`.

## Proven (by automated test unless it says otherwise)

- The wall between accounts is on by default, in every table, at the database and at the API (`tests/wall.test.ts`).
- Website chat answers from live articles, says "I do not know" otherwise, hands off to a person (`tests/webchat.test.ts`; also walked in a browser).
- Email in: signed post and signed address accepted, bad ones refused, draft made, nothing sent (`tests/email-in.test.ts`; also by `scripts/simulate.mjs`).
- Text in: carrier signature required always, right account by line, draft made (`tests/text-in.test.ts`; also by the simulate script).
- Nothing is sent without a yes; only the door calls a carrier; the catcher holds everything when no keys are set (`tests/no-send-without-yes.test.ts`).
- The same message cannot go twice, including four presses at once (`tests/send-once.test.ts`).
- Opt-outs: stop words, plain requests, strict read (`tests/opt-out.test.ts`).
- Drafts, take over, audit trail, enquiry form, staff alerts (`tests/desk.test.ts`).
- Tickets: every status move, assignment inside the account only, tags, notes that can never be sent or seen by a visitor, saved replies, search that stays inside the account (`tests/tickets.test.ts`; tag and search also walked in a browser).
- Rate limits, stand-in model with no network, model call shape against a fake server, made-up demo data (`tests/limits-and-model.test.ts`).
- Each of the three send rules was broken on purpose once and the tests failed, then restored.
- A clean clone of the private repo installs, starts and passes its tests.

## Not proven

See `KNOWN_ISSUES.md` items 1 to 7. In short: no real model, no real carrier, no real forwarder, not hand-tested by the owner, one laptop only.

## In progress

- Nothing half-done. The tree is clean at the last commit.

## Next task

- February, task 47 (optional meaning search behind an interface, tested with a fake embeddings server), then 50 (question set and score), 51, 52, 54, 55, 56, 57, 58 to 60.

## Skipped because they need a key, a carrier or the owner

- None yet. (Running a real model, a real carrier and the owner's hand test are listed in `KNOWN_ISSUES.md` 1 to 5; no task so far depended on them.)

## Notes for whoever continues

- Laptop rule: one job at a time, `nice -n 10` on installs and tests, check `uptime` first.
- Never send a real email or text. Never create a public repo. No long dashes anywhere; `npm run scan` enforces it.
- The parent engine is read-only reference; see `docs/PROVENANCE.md`.
