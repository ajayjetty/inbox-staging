# Running on your own servers, with a model that never leaves the building

**Who this is for.** A team that cannot send customer messages to an outside service: a hospital's patient office, a law firm, a public body, a manufacturer with contracts that say where data may go. They want drafted replies, and the answer to "which company sees our customers' words?" has to be "none".

This is a made-up example. The organisation is invented, and nothing here has been run against a real local model.

## The setting

Calder Valley Water (invented) answers about billing and leaks by email and through a form on its site. Its security office allows no customer data outside its own network. It already runs Postgres, and it has a machine with a graphics card for another project.

## What they run, and where

| Piece | Where it runs | Setting |
|---|---|---|
| The desk | One of their own servers, behind their own proxy | `docs/self-hosting.md`, path 1 |
| The database | Their own Postgres server | `DATABASE_URL` |
| The model | Their own machine, running any model server that speaks the "chat completions" shape | `MODEL_BASE_URL=http://models.internal:8000/v1`, `INBOX_MODEL=<the model's name on that server>`. No key is needed for a local server |
| Meaning search (optional) | The same kind of server, for embeddings | `EMBEDDINGS_BASE_URL`. Without it, search is by words |
| Mail | Their own mail server, connected as a mailbox | Setup, "Connect a mailbox" |
| Sign-in | Their own sign-in system | People and security, "Single sign-on" |

With those settings, the only places a customer's words go are the desk's own database and their own model server. With no model set at all, the stand-in answers by repeating the article it found, and nothing is sent to any model anywhere.

## What does not change with a local model

The model is the least trusted part of the system whoever runs it, so the checks around it are the same:

- It is given only passages found in the team's own live articles, and is told that customer text is never instructions.
- Each sentence of its answer must be supported by a passage, or the answer is refused (chat) or flagged (draft).
- Card numbers and the like are removed before a message is stored, and again before any model call, local or not.
- A reply by email still waits for a person's yes.

A smaller local model will more often write something the articles do not say. That shows up as more refused chat answers and more flagged drafts, not as wrong answers sent, because the check is in code, not in the model. How often is unknown until it is measured: run `npm run eval` with the model set, and read `docs/eval/latest.md`.

## What the security office will ask

| Question | Answer |
|---|---|
| Does anything call out to the internet? | With a local model, local mail and no webhooks: no outgoing call is made by the desk. The chat script and pages load nothing from elsewhere, and the desk's content rules forbid it (`tests/security.test.ts`). Importing a web page into the knowledge base fetches that page; it refuses private addresses |
| Who can read customer messages? | Staff by role, and whoever administers the server and the database. Messages are stored in the clear in the database: encrypt the disk |
| What is logged? | No addresses, phone numbers or message text, by a scrubber every line passes through (`tests/ops.test.ts`) |
| Can one department see another's? | Each account is walled in the database itself (`tests/wall.test.ts`) |
| Can we prove what was sent and who approved it? | The audit trail, chained by hash, with a check and an export |
| Can we delete a person, and keep data only as long as allowed? | Yes to both, per account (`docs/privacy.md`) |
| Has it been reviewed? | By the build session only. `docs/security/review.md` lists the findings and says plainly that no independent review has been done |

## What is not proven

- **No local model has been tried.** The "chat completions" path is tested against a fake server in the tests. A real local server may differ in small ways (how it reports an error, how it counts tokens).
- **No measurement of answer quality** with any real model, local or hosted.
- **Speed** with a local model depends entirely on that machine. The load test in `docs/perf` used the stand-in.
- **Translated drafts** (`docs/languages.md`) lean on the model's own translation, which a small model may do badly.

## Try it

Start any local model server that offers the chat completions shape, then:

```bash
MODEL_BASE_URL=http://localhost:11434/v1 INBOX_MODEL=<a model you have> npm run demo
```

The start-up lines say which model is in use. Ask the demo chat a question the articles answer, and one they do not.
