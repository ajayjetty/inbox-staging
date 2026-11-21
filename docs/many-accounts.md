# Running Inbox for many client accounts

For an agency, an IT provider or anyone who runs one install for several businesses. Each business is an **account**. An account has its own conversations, customers, articles, people, rules, keys and audit trail, and cannot see another's.

## What keeps accounts apart

- Every table that holds account data has row rules in the database itself, forced even for the table's owner. The application's queries run as a role that cannot switch them off. A query that forgets to name an account returns nothing.
- `tests/wall.test.ts` reads every such table as two accounts and checks neither sees the other's rows. It also fails if someone adds a table that holds account data and forgets the rules.
- Sign-in tables are closed to the application role altogether.
- Each account has its own audit chain, its own forwarding address (signed, so mail for one cannot be filed under another) and its own public chat key.

What they share: the server process, the database file, `INBOX_SECRET`, the model key and the carrier keys in `.env`, and the rate limiter's memory. See "What is shared" below before you promise a client anything.

## Add an account

Stop the server (the built-in database is opened by one process at a time), then:

```bash
INBOX_DATA_DIR=./data INBOX_SECRET=<the server's value> npx tsx scripts/new-account.mts "Fernhill Dental" priya@fernhill.example "Priya"
```

It prints the owner's sign-in, a first password (once), the account's chat key and its forwarding address. It sends nothing: you hand the sign-in to the owner yourself. Start the server again.

The owner signs in, opens **People and security**, and:

1. changes the first password ("Change my password"; every session of theirs ends and they sign in again);
2. turns on two-step sign-in;
3. adds their people with the lowest role that lets each do their work.

One email address belongs to one account. If you, the provider, need to work inside a client's desk, the client's owner adds you as a person there with a separate address (for example `you+fernhill@your-agency.example`), with a role they choose, and can switch you off again. There is no provider login that opens every account, on purpose: such a login would be the one thing the wall cannot stop.

## Set each account up the same way

`scripts/apply-setup.mts` applies a setup file (teams, hours, routing rules, reply-time targets) to one account. Keep one file per kind of client and apply it after creating the account:

```bash
INBOX_DATA_DIR=./data npx tsx scripts/apply-setup.mts examples/two-teams/setup.json priya@fernhill.example
```

It changes settings only. It sends nothing and touches no conversation.

## Per-account settings a provider should walk through

| Setting | Where | Why it matters across clients |
|---|---|---|
| Roles | People and security | A client's read-only viewer should not be an admin because it was quicker |
| Single sign-on | People and security | A client with its own sign-in system can require it for everyone but owners |
| Sessions | People and security | Idle time-out and allowed networks are per account |
| How long conversations are kept | People and security | Different clients have different duties; empty means keep until deleted |
| Rules for the AI | Setup | Tone, phrases never to say, subjects that always go to a person |
| Mailbox, text line, webhooks, connector | Setup | Each account's keys are stored encrypted and are never shown again |

## What is shared, and what that means

- **One model key and one set of carrier keys per install.** All accounts' model calls go out under the same key. Model use is counted per account (Reports, model cost), so you can bill it back, but one client's heavy use can hit a provider-side limit that affects all. Text lines are per account; the carrier account behind them is one.
- **One process, one database file.** A crash or a restart affects every client at once. Backups hold every client's data together: restoring one client means restoring into a copy and exporting from there.
- **Rate limits are per account per day, kept in memory.** They reset on restart.
- **`INBOX_SECRET` protects every account's stored keys and signed links.** Anyone who can read it, or the database file, can read everything. The wall is between accounts inside the application, not between you and your clients.
- **Adding an account needs a short stop** of the server until the October work on a separate database server is done.

If a client needs its own keys, its own machine, or a promise that nobody at the provider can read its data, give it its own install.

## Before you tell a client it is safe

1. Run `npm test` on the version you deploy. The wall test must pass.
2. Read `docs/security/review.md`, especially the open findings. If you put the server behind a proxy, finding F11 applies to you today.
3. Read `docs/privacy.md` for what the privacy tools do and do not do.
4. Do the hand test in `MANUAL_TEST.md` step 70 (two accounts, two browser windows) on your own install.

## Not built

A screen for the provider to list and create accounts, per-account model or carrier keys, per-account backups, moving an account to another install, usage invoices. See `KNOWN_ISSUES.md` item 41.
