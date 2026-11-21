# Build your own product on Inbox

Inbox is MIT licensed. You can run it, change it, put your name on it and sell what you build. This guide is the map: what you can build on without touching the core, where the edges are, and which promises you inherit whether you want them or not.

## Ways in, from lightest to deepest

| You want to | Use | Touches the core? | Start here |
|---|---|---|---|
| Put your client's chat on their site, in their colours and language | The chat script's options, or the plain chat page | No | Top of `public/widget.js`; `/c/<chat key>` |
| Tell the chat who a signed-in customer is | A signed token made by your server | No | `docs/chat-identity.md` |
| Read the desk from your own system, file messages into it, leave drafts | The public API and its JavaScript client | No | `docs/api/README.md`, `clients/js/` |
| Be told when things happen | Webhooks, signed, with a log | No | `docs/actions.md` |
| Let the desk do something in your system (look up an order, prepare a refund), each held for a yes | The connector and custom actions | No | `docs/actions.md`, `examples/returns/` |
| Let another AI app read and draft | The tool server | No | `docs/tool-server.md` |
| Add a channel (a messaging service, a marketplace inbox) | A channel plug-in, one file | No: loaded at start by `INBOX_PLUGINS` | `examples/custom-channel/` |
| Run it for many businesses | One account per business | No | `docs/many-accounts.md` |
| Bring a client's history with them | The importers | No | `docs/importing.md` |
| Change what the product is | Fork it | Yes | `CONTRIBUTING.md`, then the section below on what to keep |

## What you inherit

These hold for anything built through the doors above, because they sit below those doors. You do not have to implement them, and you cannot switch them off from outside.

1. **Nothing goes to a customer without a person's yes.** The API, the client and the tool server have no way to send. A channel plug-in's `send` is called only by the send door, after a yes for those exact words.
2. **The same message cannot go twice.** Four presses of Send, or a retry after a time-out, send once.
3. **An opt-out is respected** on every channel, including one you add. A plug-in does not handle "stop"; the layer above it does.
4. **One account cannot see another's data.** An API key carries its account. A table you add without row rules fails the wall test.
5. **Everything is written down**: message in, draft, yes, send, refusal, each API write with its key.

If you fork and change these, you have a different product. Say so to your customers, and change the tests on purpose rather than by accident: `tests/no-send-without-yes.test.ts`, `tests/send-once.test.ts`, `tests/opt-out.test.ts` and `tests/wall.test.ts` are the four that hold the promises.

## A worked path: a support desk for bike shops

Made up, to show the order of work.

1. **One install, one account per shop.** `scripts/new-account.mts` per shop; a setup file with your standard teams, hours and routing (`examples/two-teams/setup.json` is the pattern) applied with `scripts/apply-setup.mts`.
2. **Their knowledge.** Import each shop's help pages by address or file (Knowledge tab), or push articles from your own admin through `POST /api/v1/articles`. Create them as drafts if a person should check before they go live.
3. **Their chat.** One script tag with the shop's colour and greeting. If the shop's site has customer accounts, add the signed token so staff see who is asking.
4. **Their order system.** Write one small service that answers the connector's "look up an order" call (`examples/returns/order-system.mjs` is a whole one). The desk can then show an order and prepare a return, each held for a yes.
5. **Their old tickets.** Import them, look first.
6. **Your own screens.** Build a dashboard on the API: open tickets per shop, drafts waiting, anything unanswered. The client is one file.
7. **Check before a shop goes live.** `npm test`, the hand test in `MANUAL_TEST.md`, the open findings in `docs/security/review.md`, and `KNOWN_ISSUES.md`.

## Where the edges are today

Be straight with your own customers about these.

- **The API is small.** It reads, files, notes, drafts and writes articles. It cannot change a ticket's status, assign, tag, delete, or read notes, files or the audit trail. If your product needs those, you are adding to the core.
- **One process, one built-in database.** Fine for a demo and a first few accounts. A real Postgres server, background jobs, backups and upgrades are the October work and are not done.
- **One set of model and carrier keys per install.** Per-account keys are not built.
- **No screen for a provider** to list and create accounts. It is a command.
- **Not proven against a real model, a real mail provider, a real carrier, a real sign-in system or a real AI app.** Each is tested against a local stand-in. `STATUS.md` lists them.
- **No independent security review.**
- **Plug-ins are channels only.** There is no plug-in point for screens, reports or ticket rules yet.

## Naming and licence

"Inbox" is a working name. The MIT licence lets you rename and resell; it asks that the licence text stays with the code. It gives no warranty: what you promise your customers is yours to keep.
