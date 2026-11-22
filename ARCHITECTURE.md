# Architecture

One Node process, TypeScript run directly, Express for HTTP, Postgres for data (inside the process by default, or a server with `DATABASE_URL`). No build step.

## Where things are

| You are looking for | It is in |
|---|---|
| Where the server starts | `src/server/main.ts`, `src/server/app.ts` |
| Where a customer's message enters | `src/server/inbound.ts` (chat, email, every messaging channel) |
| Where staff requests enter | `src/server/api.ts`, guarded by `src/server/auth.ts` and the rule table in `src/server/roles.ts` |
| Where data is stored | `src/server/schema.ts` (first schema), `src/server/migrations.ts` (every change since), `src/server/db.ts` (connection and row rules) |
| The only place a model is called | `src/server/model.ts` |
| Where a message is read for what it means | `src/server/reader.ts` |
| How an answer or draft is made | `src/server/answerer.ts`, `src/server/knowledge.ts` |
| The only door out to a customer | `src/server/sendDoor.ts`, with `src/server/sendLedger.ts` (send once) and `src/server/carriers.ts` |
| Opt-outs | `src/server/optOuts.ts` |
| Audit trail | `src/server/audit.ts` |
| Erasing a person | `src/server/privacy.ts` |
| Background work | `src/server/jobs.ts`, `src/server/background.ts` |
| The screens | `public/index.html`, `public/app.js`, `public/widget.js` |

## A message, from arrival to reply

1. `inbound.ts` checks who sent it (a signature, or the chat key) and files it.
2. An exact carrier keyword (STOP) is acted on at once, with no model.
3. Anything else goes to `reader.ts`. The model returns a typed result: asks to stop, wants a person, upset, thanks, language, listed topics. Code acts on that result and never on the words.
4. If nothing could read it, a person gets it, marked, and the AI writes nothing.
5. Otherwise `answerer.ts` finds passages in live articles and writes a draft, checked against them.
6. A person presses Send. `sendDoor.ts` checks the yes for those exact words, the opt-out list, consent, then claims the send once, and hands it to a carrier. With no live keys that is a local catcher.

Website chat follows the same path. It waits for a person unless the business has turned auto-answers on.

## Rules the structure keeps

- **The wall.** Every table of account data has forced row rules. App queries run as `inbox_app` through `withAccount`. A query with no account named sees nothing. `sys` bypasses this and is limited to a list of files held by `tests/wall.test.ts`.
- **Erased means hidden.** A row rule hides an erased person's rows from the app at once. They are purged after the account's hold.
- **Each rule has a build check.** `npm run quality` runs them. See `quality/EVIDENCE.md`.
- **Stand-in.** `src/server/standInReader.ts` holds word lists for the keyless demo and tests. Only `reader.ts` may import it, and only with `INBOX_READER=stand-in`.
