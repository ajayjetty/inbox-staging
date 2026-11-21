# An agency selling a support desk to its clients

**Who this is for.** A web agency, a marketing shop or an IT provider that already builds and looks after its clients' sites, and is asked "can you also sort out our customer messages?". Reselling a paid desk means a per-seat bill that grows with every client and a product the agency cannot change. This is the other option: run one, own it, charge for the service.

This is a made-up example. The agency, clients and numbers of clients are invented. No prices are given, because none have been measured.

## The setting

Tidewater Studio (invented) looks after the websites of a dozen local businesses: a dental practice, two bike shops, a letting agent, a framing workshop. Each has a contact form that lands in someone's personal mailbox and a phone that is not answered after five.

## What the agency sets up

| Step | What they do | With |
|---|---|---|
| One install on a server they control | `npm start` behind their own proxy and certificate | `README.md`; read finding F11 in `docs/security/review.md` first |
| One account per client | A command per client; hand the owner sign-in to the client | `docs/many-accounts.md`, `scripts/new-account.mts` |
| The same starting set-up for each kind of client | A setup file for "shop", another for "practice" | `scripts/apply-setup.mts`, `examples/two-teams/` |
| Each client's own knowledge | Import their existing help and policy pages by address; the client's owner checks and makes them live | Knowledge tab |
| The chat on each client's site, in their colours | One script tag the agency adds to the site it already maintains | `public/widget.js` options |
| The contact form | Point the form at the enquiry address, or have the site's server file each message through the API | `docs/api/README.md` |
| Email | Forward the client's support address, or connect the mailbox | `docs/email.md` |
| Their old mail | Import the support mailbox so history is there on day one | `docs/importing.md` |
| A report the agency sends each month | Pull open and solved counts per client through the API | `clients/js/` |

## What the client sees

Their own desk at the agency's address, with their name on it, their people and nobody else's data. A customer writes on the website at nine in the evening. The chat answers from the client's own published articles, or says it does not know and that a person will reply. In the morning there is a drafted reply waiting. Someone at the client reads it, fixes a sentence and presses Send.

Nothing goes out that the client's own staff did not approve. For an agency that matters twice: the client stays responsible for what is said in their name, and the agency is not the one who "sent the wrong thing".

## What the agency can honestly promise, and what it cannot

Can, because a test holds it:
- one client cannot see another's data (`tests/wall.test.ts`);
- nothing is sent without a person's yes, once, and never after an opt-out;
- a client can export or delete one person's data, and set how long conversations are kept;
- every send, approval and change is in an audit trail the client can check.

Cannot, today:
- **"Nobody at the agency can read your data."** The agency runs the server and can read the database. If a client needs that promise, give them their own install.
- **Uptime figures.** One process and one database file serve every client. A restart is a short stop for all of them. Backups hold all clients together.
- **Separate bills from the model or text provider per client.** One key per install. Model use is counted per account in Reports, so it can be charged back, but the provider's invoice is one.
- **Compliance with any law by installing it.** See `docs/privacy.md`.
- **That it has been proven with real providers.** It has not (`STATUS.md`).

## Where the agency adds its own value

The licence lets the agency rename it, theme it and build on it. The things clients pay for are not the software: writing the first set of articles from the client's existing pages, connecting their order or booking system so the desk can look things up (`docs/actions.md`), a monthly review of questions the articles did not answer (Knowledge tab, "gaps"), and being the person who picks up the phone when something breaks.

## Before taking the first paying client

1. Walk `MANUAL_TEST.md` on your own install, including step 70 (two accounts side by side).
2. Read `KNOWN_ISSUES.md` end to end and decide which items you will tell clients about. Items 17, 41 and the open findings in the security review are the ones an agency meets first.
3. Decide who holds the server password and the secret, and write it down.
4. Start with one friendly client and the catcher on: approved messages are held locally until you switch live sending on.
