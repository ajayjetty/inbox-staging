# Inbox

> **Status, 2026-11-21: not ready to rely on.** Only version 1 (one command, three channels, a draft that waits for a yes) is being verified, and it has **not** passed its quality gate: see `QUALITY-AUDIT.md`. Everything else described below exists as code that was built early and has not been verified. The claims on this page have not yet been checked one by one against proof. Read `VERSIONS.md` first.

An open-source AI customer service desk. MIT licensed. Working name.

One place for customer conversations from **website chat, email and text**, with other messaging channels as plug-ins. The website chat answers visitors from your own knowledge articles. For email and text, the model drafts a reply and a person sends it, edits it or throws it away. A person can take any chat over from the AI.

Three promises, each kept by a test in this repo:

1. **Nothing goes to a customer by email or text without a person's yes.** There is one door for outgoing messages and it refuses anything without a recorded yes (`tests/no-send-without-yes.test.ts`).
2. **The same message cannot go twice.** A claim is written to the database before sending, so two clicks at the same moment send one message (`tests/send-once.test.ts`).
3. **Opt-outs are respected, and one account can never see another's.** A stop word or a plain request to stop blocks later sends; if the opt-out list cannot be read, nothing is sent (`tests/opt-out.test.ts`). The wall between accounts is enforced by database row rules and is on by default (`tests/wall.test.ts`).

## Try it in one command

You need Node 20 or newer. No database to install, no Docker, no keys.

```bash
npm install
npm run demo
```

Open http://localhost:4100 and sign in with the details printed in the terminal. The demo loads two made-up shops with conversations on all three channels.

- **Stand-in model.** With no key set, a stand-in model answers. It makes no network call and only repeats what your articles say, or says it does not know.
- **Local catcher.** Approved messages are written to the Sent tab. Nothing leaves your machine.
- **Pretend to be a customer:** `node scripts/simulate.mjs email` or `node scripts/simulate.mjs text`, or open http://localhost:4100/demo-site.html and use the chat.

`MANUAL_TEST.md` walks through everything in about ten minutes.

## Your own keys

One file. Copy `.env.example` to `.env`.

| Setting | What it does |
|---|---|
| `ANTHROPIC_API_KEY`, `INBOX_MODEL` | Use a real model for wording. It is still given only the passages found in your articles, and its answer is checked against them in code |
| `MODEL_BASE_URL`, `MODEL_API_KEY` | Or any server that speaks the chat completions shape, including a local model server |
| `EMBEDDINGS_BASE_URL` and friends | Optional meaning search on top of word search |
| `INBOX_DATA_DIR` | Keep the database on disk (the demo keeps it in memory) |
| `INBOX_SECRET` | Signs forwarding addresses and inbound mail. Set a long random value |
| `INBOX_LIVE_SEND=yes` plus a connected mailbox (Setup tab), or `RESEND_API_KEY` and `INBOX_FROM_EMAIL`; `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` for text | Real sending. Off unless switched on by name. **Not yet run against a live carrier or mail provider, see `KNOWN_ISSUES.md`** |

## How it works

| Part | File |
|---|---|
| The one door for outgoing messages | `src/server/sendDoor.ts` |
| Send-once ledger | `src/server/sendLedger.ts` |
| Opt-outs | `src/server/optOuts.ts` |
| The wall between accounts | `src/server/db.ts`, `src/server/schema.ts` |
| Website chat, email in, text in, enquiry form | `src/server/inbound.ts` |
| Answering and drafting | `src/server/answerer.ts`, `src/server/knowledge.ts`, `src/server/model.ts` |
| What a person does on the desk | `src/server/desk.ts`, `src/server/api.ts` |
| Tickets: status, assignment, priority, tags, internal notes, saved replies, search | `src/server/tickets.ts` |
| Teams, routing rules, assignment, rule log | `src/server/routing.ts` |
| Business hours, targets, escalation | `src/server/hours.ts`, `src/server/targets.ts` |
| Hand-off to a person, suggestions, satisfaction question | `src/server/handoff.ts`, `src/server/suggest.ts`, `src/server/satisfaction.ts` |
| Knowledge imports, reviews and gaps, account rules | `src/server/imports.ts`, `src/server/reviews.ts`, `src/server/rules.ts` |
| Email: threading, cleaned HTML, quote trimming, files | `src/server/emailParse.ts`, `src/server/inbound.ts` |
| Connected mailbox (IMAP in, SMTP out), bounces, unsubscribe, acknowledgement | `src/server/mailbox.ts`, `src/server/emailEvents.ts` |
| Messaging channels as plug-ins (text, WhatsApp), delivery status | `src/server/channels.ts` |
| Texting: record of agreement, opt back in, quiet hours, length | `src/server/texting.ts`, `src/server/phone.ts` |
| Actions in other systems (proposal, yes, run once), webhooks, custom fields | `src/server/actions.ts`, `src/server/connector.ts`, `src/server/events.ts`, `src/server/fields.ts` |
| Form filling from the ticket, with no model call | `src/server/forms.ts` |
| Reports: honest resolution counts, times, repeat contacts, topics, model cost | `src/server/analytics.ts`, `public/chart.js` |
| Analysis notebooks (Python, optional) | `analytics/` |
| Roles, people, two-step sign-in, single sign-on, session rules | `src/server/roles.ts`, `src/server/people.ts`, `src/server/totp.ts`, `src/server/sso.ts`, `src/server/auth.ts` |
| Audit trail | `src/server/audit.ts` |
| Inbox screen and website chat script | `public/` |

A note on website chat: by default the chat answers a visitor directly, but only with text from an article you have published, and it says "I do not know" otherwise. Publishing an article is your yes for that answer. If you want to approve every chat answer too, set the account's `web_chat_mode` to `draft`.

## Tests

```bash
npm test
```

583 tests, no key needed, no network. `npm run eval` scores the answerer on a fixed question set and writes `docs/eval/latest.md`. `INBOX_TEST_DATABASE_URL=postgres://... npm run test:server` runs the same tests against a Postgres server (each test file gets its own new database there). `npm run scan` checks the repo for secrets and real-looking contact details. `npm run typecheck` checks types.

## Where this is going

- `ROADMAP.md`: twelve months, December 2026 to November 2027. Targets, not promises.
- `TASKS.md`: the 200 tasks behind it.
- `docs/STATE-OF-THE-ART.md`: how other desks work, with sources, and the gap list.
- `docs/security/review.md`: the threat model, every public address, and the findings. `docs/privacy.md`: what the privacy tools do and do not do. `docs/many-accounts.md`: one install for several businesses.
- `docs/api/README.md`: the public API (read the desk, write articles, file a message from another system, leave a draft). `docs/api/openapi.json` is the description file. It cannot send to a customer.
- `docs/importing.md`: moving history in from another desk or a mailbox file. `docs/chat-identity.md`: telling the chat who a signed-in visitor is.
- `clients/js/`: a JavaScript client for the API. `docs/tool-server.md`: a tool server so another AI app can read and leave drafts (it cannot send).
- `docs/build-on-inbox.md`: every way to build on it without touching the core, and `examples/custom-channel/`: a whole messaging channel in one file.
- `docs/upgrading.md`: upgrades, going back, and moving to a Postgres server.
- `docs/languages.md`: the desk in English or Spanish, and what happens when a customer writes in Spanish, French or German.
- `docs/accessibility.md`: a walk of every screen against WCAG 2.2, with findings.
- `docs/perf/README.md`: what a load test measured on both databases, and what it did not. `examples/deploy/render.yaml`: a one-click deploy file for one host.
- `docs/self-hosting.md`: three ways to run it for real (a server you look after, Docker Compose, a hosting platform).
- `docs/release/1.0-rc.md`: the release candidate on one page, and what is left for the owner. `CHANGELOG.md`, `SUPPORT.md`, `docs/comparison.md`, `docs/what-you-can-build.md`, `docs/licences.md`. `npm run docs` builds all of it as a site into `site/`.
- `docs/why-the-ai-did-not-know.md`: the six reasons the chat hands a question to a person, and how to see which.
- `KNOWN_ISSUES.md`: what does not work yet. Read it before relying on anything.
- `STATUS.md`: where the build is today.

## What Inbox is not

It does not send on its own. It is a desk for people who answer customers, with a model that helps them. Voice calls are out of scope.
