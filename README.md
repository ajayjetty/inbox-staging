# Inbox

> **Status: private, not released.** Version 1 is being verified against a written quality standard (`QUALITY-AUDIT.md`, `VERSIONS.md`). The repository also holds code for later versions. It was built early, has not been verified, and is **not** claimed below.

An open-source AI customer service desk. MIT licensed. Working name.

One place for customer conversations from **website chat, email and text**. The model drafts a reply from your own knowledge articles, and a person sends it.

## What V1 does

Each line has a named test: see `quality/CLAIMS.md`.

- One command starts a demo with made-up data and no key.
- Website chat, email and text arrive in one list.
- A model drafts a reply and a person sends, edits or discards it.
- Website chat waits for a person unless the business turns answers on.
- With answers on, the chat answers only from live articles.
- When no article covers it, the chat says it does not know.
- A person can take a chat over and the AI stops.
- Nothing goes by email or text without a person's yes.
- The same message cannot go twice.
- A stop keyword works with no model.
- A stop in any words is honoured when a model reads it.
- A message nothing could read goes to a person, with no AI reply.
- One account cannot see another's data, enforced by the database.
- Every step is in an audit trail that shows a later edit.
- Nothing real is sent unless live sending is switched on by name.

**What has not been proven:** no real model, mail provider or text carrier has been used. Every AI flow has run only against a stand-in or a fake server. No real team has used it, and nobody independent has reviewed it. `KNOWN_ISSUES.md` has the full list.

## Try it in one command

You need Node 20 or newer. No database to install, no Docker, no keys.

```bash
npm install
npm run demo
```

Open http://localhost:4100 and sign in with the details printed in the terminal. The demo loads two made-up shops with conversations on all three channels.

- **Stand-in model.** With no key set, a stand-in answers. It makes no network call and only repeats what your articles say, or says it does not know. It reads messages with crude word lists, for the demo only.
- **Auto-answers are on in the demo** to show the chat. A new account starts with them off.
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

One page: `ARCHITECTURE.md`.

## Tests

```bash
npm test
```

The tests need no key and no network. `npm run eval` scores the answerer on a fixed question set and writes `docs/eval/latest.md`. `INBOX_TEST_DATABASE_URL=postgres://... npm run test:server` runs the same tests against a Postgres server (each test file gets its own new database there). `npm run scan` checks the repo for secrets and real-looking contact details. `npm run typecheck` checks types.

## Where to read next

- `VERSIONS.md`: what each version solves and its pass or fail gate.
- `KNOWN_ISSUES.md`: what does not work. Read it before relying on anything.
- `QUALITY-AUDIT.md` and `quality/EVIDENCE.md`: the audit, and the commands behind it.
- `SECURITY.md`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SUPPORT.md`, `UPGRADING.md`, `CHANGELOG.md`.

## What Inbox is not

It does not send on its own. It is a desk for people who answer customers, with a model that helps them. Voice calls are out of scope.
