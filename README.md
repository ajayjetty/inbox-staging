# Inbox

**An open-source, self-hosted customer service desk where AI drafts and a person decides.** MIT licensed. "Inbox" is a working name.

> **Status: private, not released.** Version 1 has not passed its quality gate. See [Limits](#limits-and-known-issues) before relying on it.

![The Inbox desk: a list of conversations from chat, email and text, with an AI draft waiting for a person](docs/img/readme-desk.jpg)

*The demo, running from a clean clone with made-up data and no key.*

## What it is

Inbox puts **website chat, email and text** in one list. A model drafts replies from your own knowledge articles, and a person sends, edits or discards them.

## Who it is for

- Teams that answer customers and want AI help without letting it send on its own.
- Developers and service firms who want a desk they can read, run and change themselves.

It is not a voice system, and it is not an autonomous agent.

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

**What has not been proven:** no real mail provider or text carrier has been used. A real model has run the 15-case V1 eval three times on made-up data, on `claude-haiku-5-5`. The first run passed 14. After fixes the second passed all 15, and so did a third after the answer check changed. That is a small set written by the project, on one model. No real team has used Inbox, and nobody independent has reviewed it.

## Quickstart

You need Node 22, the version CI and the clean-clone check use. Only Node 22.20 has been tried. `package.json` asks for Node 22 or newer, and npm only warns on an older version. No database, Docker or keys are needed.

```bash
git clone <this repository>
cd inbox-staging
npm install
npm run demo
```

Open http://localhost:4100 and sign in with the details printed in the terminal. The demo loads two made-up shops.

- **Stand-in model.** With no key, a stand-in repeats what your articles say, or says it does not know. It makes no network call.
- **Auto-answers are on in the demo** to show the chat. A new account starts with them off.
- **Local catcher.** Approved messages go to the Sent tab. Nothing leaves your machine.
- **Act as a customer:** open http://localhost:4100/demo-site.html, or run `node scripts/simulate.mjs email`.

[MANUAL_TEST.md](MANUAL_TEST.md) walks through the product by hand.

## Configuration

Copy `.env.example` to `.env`. It documents every setting, and a build check holds that list to the code.

| Setting | What it does |
|---|---|
| `ANTHROPIC_API_KEY`, `INBOX_MODEL` | Use a real model. It sees only passages from your articles, and its answer is checked against them in code |
| `MODEL_BASE_URL`, `MODEL_API_KEY` | Or a server that speaks the chat completions shape, including a local one |
| `EMBEDDINGS_BASE_URL` and related | Optional meaning search on top of word search |
| `DATABASE_URL` | Use a Postgres server instead of the built-in database |
| `INBOX_DATA_DIR` | Keep the built-in database on disk. The demo keeps it in memory |
| `INBOX_SECRET` | Signs forwarding addresses and inbound mail. Required when data is kept |
| `INBOX_LIMIT_CHAT_PER_10_MIN` | Chat messages allowed per caller. [All limits](quality/LIMITS.md) |
| `INBOX_LIVE_SEND=yes`, plus carrier settings | Real sending. Off unless switched on by name, and **never yet run against a live carrier** |

Hosting is covered in [docs/self-hosting.md](docs/self-hosting.md). The Docker files there have never been built or run.

## Architecture

Node 22 and TypeScript, Express, and Postgres or the built-in PGlite. Row rules in the database keep accounts apart, every outgoing message passes through one send door, and the model returns typed readings that code acts on. One page: [ARCHITECTURE.md](ARCHITECTURE.md).

## Also in the repository

Single sign-on, two-step sign-in, roles, audit export, retention, routing, reports, a public API, importers and more are included under the same MIT licence. They have automated tests but were built ahead of the version plan, so **they are not covered by the V1 claims above** and will be verified version by version ([VERSIONS.md](VERSIONS.md)).

## Use cases

Written examples, none of them a real deployment: [shop](docs/use-cases/shop.md), [software support](docs/use-cases/software-support.md), [clinic](docs/use-cases/clinic.md), [repair](docs/use-cases/repair.md), [agency](docs/use-cases/agency.md), [freelancer](docs/use-cases/freelancer.md), [your own servers](docs/use-cases/own-servers.md), [regulated teams](docs/use-cases/regulated.md).

## Limits and known issues

- No real carrier, mail provider or customer has used it.
- Search and the check of AI answers still rely on word matching.
- Rate limits are kept in memory for each process.
- Accessibility was checked with automated tools, not with a screen reader.
- Docker has never been run, and it has run on one laptop and in CI only.

The full list is in [KNOWN_ISSUES.md](KNOWN_ISSUES.md). The check-by-check audit is in [QUALITY-AUDIT.md](QUALITY-AUDIT.md).

## Development

```bash
npm test            # no key, no network
npm run typecheck
npm run quality     # build checks: rules, claims, settings, links, licences, scan
```

Current count, 2026-12-08 on the `v2` branch: 679 passed, 5 skipped, 0 failed. Every measured result, test counts and real-model runs included, is in [METRICS.md](METRICS.md).

CI runs these on both databases, plus a dependency audit, a secret scan over the whole history, the quick start and an accessibility check.

## Project

[Roadmap](ROADMAP.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [Code of conduct](CODE_OF_CONDUCT.md) · [Support](SUPPORT.md) · [Changelog](CHANGELOG.md) · [Metrics](METRICS.md) · [Status](STATUS.md) · [Upgrading](UPGRADING.md) · [Third-party notices](THIRD_PARTY_NOTICES.md)

## Licence

[MIT](LICENSE)
