# Threat model and security review

Date: 2026-11-21. Reviewed at: the commit that adds this file.

**Read this first.** This review was done by the same build session that wrote the code, by reading every public address and the code behind it. It is not an independent review and not a penetration test. Nobody outside has attacked a running install. Treat it as a careful first pass and a list of what to check again, not as a clean bill of health.

## What is being protected

1. **Customer messages and details** held by one account: names, addresses, phone numbers, what they wrote.
2. **The promise that nothing reaches a customer without a person's yes**, once only, and never after an opt-out.
3. **The wall between accounts** on one install.
4. **Keys** for outside services: mailbox passwords, webhook and connector secrets, the single sign-on client secret, two-step keys.
5. **The audit trail**: what happened, who did it, in an order that cannot be quietly edited.

## Who might attack, and from where

| Who | What they can reach | What they want |
|---|---|---|
| A stranger on the internet | Every public address below, the chat on a business's site | Read other people's conversations, make the desk send messages, run up model cost, take the desk down |
| A customer, or someone writing as one | Chat, email and text into the desk | Make the AI say or do something it should not (instructions hidden in a message), get a link or a script shown to staff |
| A member of staff on another account | Their own sign-in on the same install | Read or change another account's data |
| A member of staff with a low role | Their own sign-in | Do what only an admin or owner may do |
| Someone who can send forged calls to the inbound addresses | The email, text and channel intake | File messages that look like they came from a customer, or mark addresses as bounced |
| An outside system the desk calls | The answers to webhooks, connector calls, page imports, single sign-on | Make the server fetch something inside the private network, or sign someone in as another person |
| Someone with a copy of the database | The stored rows | Read keys, edit the audit trail |

Not in the model: an attacker who owns the machine or the process. They can read `INBOX_SECRET` and everything it protects.

## Every public address

Each row is an address that answers without a staff sign-in. A test (`tests/security.test.ts`) fails if an address is added that is not in this table.

| Address | Who is meant to call it | How the caller is checked | Limits | Reviewed result |
|---|---|---|---|---|
| `POST /api/login` | Staff | Email and password (scrypt), then a two-step code if on; refused outside allowed networks; needs the app's own header | 10 tries per caller per 10 minutes; body 200 kB | Finding F5, fixed |
| `POST /api/logout` | Staff | Ends the session named by the cookie; nothing else | Body 200 kB | Fine. A forged call can only sign someone out |
| `POST /api/sso/start` | Staff | None needed: it returns an address at the account's own sign-in system | 10 per caller per 10 minutes | Finding F8, accepted |
| `GET /api/sso/callback` | The sign-in system, through the browser | One-time state tied to one account, code exchange, signed token checked for issuer, audience, time and nonce (eleven forgeries are tested in `tests/roles.test.ts`) | State lasts ten minutes | Fine |
| `GET /api/me` | The desk page | Session cookie | None | Fine. Says nothing without a session |
| `POST /api/public/chat` | A visitor on a business's site | The account's public chat key; a visitor key the browser made | 15 per caller per 10 minutes, 300 per account per day, 2000 characters, body 200 kB | Finding F2, fixed. See F9 |
| `GET /api/public/chat` | The same visitor | Chat key and visitor key; returns only that visitor's conversation | 400 reads per caller per 10 minutes | Finding F4, fixed |
| `GET /api/public/help` | Anyone | Chat key; live articles only | Shares the chat limit | Fine. Drafts are never returned (tested) |
| `POST /api/public/enquiry` | A visitor | Chat key; a hidden trap field | 5 per caller per hour, 200 per account per day | Finding F2, fixed |
| `POST /api/public/unsubscribe` | A mail program or a person | A signed link made for one address on one account | 5 per caller per hour | Fine. Can only opt out the address the link was made for |
| `GET /api/public/unsubscribe` | A person | The same signed link; the page has one button and no script | None | Fine. The link value is encoded before it is put in the page |
| `GET /api/public/media/:token` | A text carrier fetching a picture | A signed link naming one file, with an end time; only pictures attached to a draft | None | Fine |
| `POST /api/inbound/email` | A mail forwarder | HMAC-SHA256 over the time and the raw body with `INBOX_SECRET`, no more than five minutes old; the forwarding address is itself signed per account | 60 a minute; body 8 MB | Fine. F10, fixed |
| `POST /api/inbound/email-event` | A mail service reporting a bounce | The same signature, with its time | Body 8 MB | Fine. F10, fixed |
| `POST /api/inbound/channel/:name` | A messaging provider | The plug-in's own check; refused when it cannot be checked, and nothing in the request is read | 60 a minute | Finding F19, fixed. See F11 |
| `GET /api/inbound/channel/:name` | A provider proving it owns the address when a line is set up | The plug-in's own challenge check; refused when the plug-in has none | None | Fine. Reads and changes nothing |
| `GET /api/v1/conversations` | Another program, for the account | An API key in the Authorization header. The key names its account, so every query runs behind the wall as that account. Only the key's hash is stored | 300 a minute per key; 30 wrong keys per caller per 10 minutes; body 200 kB | Fine. The same holds for every `/api/v1` address below |
| `POST /api/v1/conversations` | The same | Key that may write | The same | Fine. Files a message as from a customer; sends nothing |
| `GET /api/v1/conversations/:id` | The same | Key that may read | The same | Fine |
| `GET /api/v1/conversations/:id/messages` | The same | Key that may read | The same | Fine |
| `POST /api/v1/conversations/:id/notes` | The same | Key that may write | The same | Fine. Notes are never sent |
| `POST /api/v1/conversations/:id/drafts` | The same | Key that may write | The same | Fine. Leaves a draft that waits for a person's yes. No `/api/v1` address sends to a customer (tested) |
| `GET /api/v1/customers` | The same | Key that may read | The same | Fine |
| `GET /api/v1/customers/:id` | The same | Key that may read | The same | Fine |
| `GET /api/v1/articles` | The same | Key that may read | The same | Fine |
| `POST /api/v1/articles` | The same | Key that may write | The same | See F20 |
| `GET /api/v1/articles/:id` | The same | Key that may read | The same | Fine |
| `PUT /api/v1/articles/:id` | The same | Key that may write | The same | See F20 |
| `GET /c/:key` | A visitor following a link | The account's public chat key; the visitor is a random cookie only this page reads; the page runs no script and every message is escaped | Shares the chat read limit | Fine. A message with markup in it is shown as text (tested) |
| `POST /c/:key` | The same visitor, sending a message | The same. A form on another site cannot use the visitor's cookie, so it can only start a new chat, as anyone can | The chat limits: 15 per caller per 10 minutes, 300 per account per day, 800 characters | Fine |
| `GET /health` | A load balancer or a container's health check | None. It answers `{"ok":true}` or `{"ok":false}` and nothing else | None | Fine. It tells a stranger only that a server is here, which the open port already does |
| `GET /metrics` | A monitoring tool | The key in `INBOX_METRICS_TOKEN`, compared in constant time. With no key set the address answers 404, the same as a wrong key | None | Fine. Counts of requests by route pattern and a few whole-install totals; no account, name or message |

Static files (`/`, `/app.js`, `/widget.js`, `/help.html`, `/demo-site.html` and the rest of `public/`) are served to anyone. They hold no data. Hidden files are not served.

Everything under `/api/desk/` needs a session, the app's own header on any change, and a line in the role table. An address with no line is refused for everyone (`tests/roles.test.ts`).

## Findings

Severity is the reviewer's judgement: **high** means a promise could be broken, **medium** means real harm with some luck or effort, **low** means hardening.

| # | Finding | Severity | State | Kept fixed by |
|---|---|---|---|---|
| F1 | The desk could be shown inside a frame on another site, and it had no rule on what scripts may run. A hidden frame is the usual way to steal a click, and here a click can be the yes that sends a message. The session cookie is not sent to a frame on another site in current browsers, which is why this was not rated higher. | Medium | **Fixed.** Every answer now forbids framing, except the public help page. The desk page allows only script files from its own server, and pictures only from its own server, which also stops a tracking picture in an email from loading. | `tests/security.test.ts` F1 |
| F2 | Any address, including the public ones, accepted an 8 MB body before checking who was calling. | Medium | **Fixed.** 200 kB everywhere except inbound mail and signed-in staff, which keep 8 MB. | F2 |
| F3 | A body that was not valid JSON got the web framework's own error page, which includes file paths and a stack unless `NODE_ENV=production` is set. | Low | **Fixed.** A plain one-line answer. | F3 |
| F4 | Reading a chat by visitor key had no limit, so keys could be guessed as fast as the server answered. | Low | **Fixed.** 400 reads per caller per 10 minutes. The chat script makes long random keys; see F9 for the keys the server accepts. | F4 |
| F5 | Sign-in returned at once for an email nobody has, and only did the slow password check for a real one. The time taken told a caller which addresses are staff. | Low | **Fixed.** The same work is done either way, and the answer is the same words. | F5 |
| F6 | The audit trail could be edited by anyone with database access and nobody would know. | Medium | **Fixed in task 144.** Each row carries the hash of the one before; a check finds a changed, removed or blanked row. Limit: see `KNOWN_ISSUES.md` item 36. | `tests/privacy.test.ts` |
| F7 | Card numbers and ID numbers typed by a customer were stored and could reach a model. | Medium | **Fixed in task 148**, narrowly. Limit: `KNOWN_ISSUES.md` item 37. | `tests/privacy.test.ts` |
| F8 | `POST /api/sso/start` answers differently for an email on an account that uses single sign-on and one that does not, so a caller can learn that an address belongs to such an account. | Low | **Accepted.** The sign-in page has to send the person somewhere. It is limited to 10 tries per caller per 10 minutes. | |
| F9 | The server accepted a visitor key of 8 characters. The chat script always makes a long random one, but a page written by someone else could use a short one, and a short key is easier to guess. | Low | **Fixed** (task 205). A visitor key must be 16 to 64 characters with at least six different ones. A checked visitor's chat does not depend on a browser key at all. | `tests/security.test.ts` |
| F10 | The inbound mail signature covered the body but carried no time, so a captured post could be sent again. | Low | **Fixed** (task 206). The time is signed with the body and a post more than five minutes old is refused. Inside those five minutes a repeated message is still dropped by its message id. | `tests/security.test.ts` |
| F11 | The server did not trust a proxy's word for the caller's address. Behind a reverse proxy, every caller then looked like the proxy: per-caller limits became one shared limit, and "allowed networks" for sign-in could not work. | Medium for anyone hosting behind a proxy | **Fixed.** `INBOX_TRUST_PROXY` says how many proxies stand in front (none by default). The address is read exactly that many hops back, so a caller cannot choose it by sending the header. Setting it higher than the truth would let them. | `tests/security.test.ts` F11 |
| F12 | Limits live in memory. They reset on restart and are not shared between processes. | Low | **Open.** `KNOWN_ISSUES.md` item 18. | |
| F13 | A per-account daily limit on chat was also a way to switch a business's chat off for the day. | Low | **Fixed by removal** (owner's ruling R3). Only per-caller limits remain, set by the operator, with a warning to the business when one is reached. Many callers can still cause many model calls, so an operator should watch usage. | `quality/LIMITS.md` |
| F14 | No header tells browsers to use only an encrypted connection. The session cookie is marked secure only when the public address starts with https. | Low | **Open, with a guard.** Whoever hosts it sets the header at the proxy that holds the certificate (`docs/self-hosting.md` shows how). The server refuses to start with live sending on and a public address that is not https. | `tests/ops.test.ts` |
| F15 | If `INBOX_SECRET` was not set, a random one was made at start. Stored keys and signed links then stopped working after a restart. | Low | **Fixed.** A server that keeps data (a data folder or a Postgres server) refuses to start without a secret of its own, with a short one, or with a placeholder. The demo and the tests, which keep nothing, are unchanged. | `tests/ops.test.ts` |
| F16 | Text hidden in a customer message that tries to instruct the AI. | Medium | **Handled, with a stated limit.** The model sees only passages from the account's own live articles and is told customer text is never instructions; each sentence of an answer must be supported by a passage; a 60-message attack set runs in the tests against the stand-in model. It has not been run against a live model (`KNOWN_ISSUES.md`). And whatever the model writes, a reply by email or text still waits for a person's yes. | `tests/quality.test.ts` |
| F17 | Formatted email shown to staff. | Medium | **Handled.** The HTML is cleaned on the way in, shown in a frame that may run no script, and the desk page's own rules now block outside pictures too. | `tests/email-threads.test.ts`, F1 |
| F18 | Addresses the server is asked to fetch (page imports, webhooks, the connector, custom actions, single sign-on). | High if missed | **Handled.** One guard refuses private, local and link-local addresses after looking the name up, and redirects are not followed. | `tests/knowledge.test.ts`, `tests/actions.test.ts`, `tests/roles.test.ts` |
| F19 | The channel intake answered every kind of request (PUT, DELETE and thirty more), not only the two it needs. Each was still checked by the plug-in, so nothing got in, but an address should answer only what it is for. | Low | **Fixed.** GET and POST only. | the address list test |
| F20 | A key that may write can change live articles, and live articles are what the AI answers website visitors from. A stolen write key could therefore put words in the chat's mouth without a person's yes. It cannot send email or text. | Medium | **Fixed by offering a safer key** (task 208). A `draft_only` key can file messages, add notes, leave drafts and write articles only as drafts; it cannot make an article live, edit a live one or take one down. Keys can also be given an end date, and what each key wrote can be listed (task 209). A full `write` key can still change live articles: give one only to a system that needs it. | `tests/public-api.test.ts` |
| F21 | A name or email typed into the website chat proves nothing, and staff could mistake it for the customer. | Medium | **Handled in task 162.** A business's own server can vouch for a signed-in visitor with a signed token; the desk marks such a chat as checked and any other as "not checked". Twelve kinds of forged token are refused in the tests. A chat without a token is still open to pretence, and staff must read the mark. | `tests/chat-identity.test.ts` |
| F22 | The tool server lets another AI app read customer messages, and those can carry instructions meant for that app. | Medium | **Handled by keeping the tools small.** No tool sends or changes an article; the worst a fooled app can do is leave a bad draft or note, and a person reads the draft. A planted message is in the tests. What the app does with what it reads is outside this project's control (`docs/tool-server.md`). | `tests/tool-server.test.ts` |
| F23 | The idle time-out counted every request as use, including the ones the desk makes by itself every few seconds. A desk left open in a browser was therefore never signed out, which is the very case an idle time-out is for. Found on 2026-11-21 while building the time-out warning. | Medium | **Fixed.** The desk marks its own background requests, and the server answers them without counting them as use. A person's own action, or pressing "stay signed in", is what keeps a session going. Someone who writes their own client could leave the mark off; the control is against a desk left unattended, not against the person signed in. | `tests/roles.test.ts` |
| F24 | The guard in F18 checked where a name pointed and then fetched by name, so a host could answer the check with a public address and the connection with a private one. The outside system's address was checked only when saved. Found by the build session on 2026-11-29. | High | **Fixed on branch `v2`, not on `main`.** One function (`publicFetch.ts`) checks the address the connection is opened to, on every call, for imports, webhooks, the outside system, custom actions and single sign-on. | `tests/security.test.ts` |
| F25 | The role table compared addresses letter by letter, while the server ignores letter case and reads "1.0" as customer 1. A read-only person could read the staff list, audit trail, API key list and customer exports by writing the address another way. Reproduced on 2026-12-04. | High | **Fixed on branch `v2` and on `fix-security`, not on `main`.** The table ignores letter case and covers anything the server reads as an id. | `tests/roles.test.ts` |
| F26 | Starting the two-step sign-in setup again switched two-step off with no code. Anyone at an open session could do it. Reproduced on 2026-12-04. | High | **Fixed on branch `v2` and on `fix-security`, not on `main`.** It is refused while two-step is on. | `tests/roles.test.ts` |
| F27 | The private-network check treated some private addresses written in IPv6 as public: IPv4 inside IPv6 (`::7f00:1`, `64:ff9b::`, `2002:`) and the old site-local range. Whether one can be reached depends on the network. Found on 2026-12-04. | Low | **Fixed on branch `v2`, not on `main`.** Only the public IPv6 range is allowed, and an IPv4 address carried inside is checked as itself. | `tests/knowledge.test.ts` |
| F28 | Card, bank and ID numbers were removed from a message before it was stored, but the same words were kept in full in alerts, ticket subjects, staff notes, the audit trail, hand-off notes, unanswered questions and records of agreement, and were sent in full to webhooks. Reproduced on 2026-12-04. Rows stored before the fix keep theirs. | High | **Fixed on branch `v2`, not on `main`.** They are taken out once, where each message comes in, and again before a webhook is called. | `tests/privacy.test.ts`, `tests/actions.test.ts` |

Packages: `npm audit --omit=dev` reported no known problems in what the server runs, on the review date. That says only that none were published yet. The test tools (the test runner and what it is built on) do have published advisories about their own development server; they are not part of a running install, and the fix is a major upgrade that has not been done.

## What was not looked at

- A running install on the internet, with a real proxy, certificate and mail provider.
- The Python notebooks in `analytics/`. They read an export file and have no network address.
- Denial of service by sheer volume. The limits above are per caller and per account, not a defence against a flood.
- The database engine and the libraries themselves, beyond the advisory check.
- Anything physical or social: who has the server password, who can read backups.

## What an independent reviewer should try first

1. Break the wall: any staff address with another account's ids, and every search or filter that takes free text.
2. Get a message sent without a yes: every path that ends in `sendToCustomer`, and the two standing approvals (acknowledgement and stop confirmation).
3. The single sign-on callback with a hostile sign-in system.
4. The cleaned email HTML, with a current list of browser tricks.
5. The findings marked open above.
