# STATUS

Last updated: 2026-11-21

Inbox (working name) is an open-source (MIT) AI customer service desk: website chat, email and text in one list; the model drafts; a person sends. This file lets another person or AI continue from this repo alone. Private backup: `ajayjetty/inbox-staging` (checked PRIVATE). Nothing public exists; publishing is the owner's yes.

## How to run it

The desk needs only Node. The analysis notebooks need Python and are optional (`analytics/README.md`).

```bash
npm install
npm run demo        # http://localhost:4100, sign-in details are printed; no keys needed
npm test            # 499 tests, no key, no network, 2 workers at most
npm run typecheck
npm run eval        # scores the answerer on 40 fixed questions, writes docs/eval/latest.md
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
- February tasks 47, 50, 51, 52, 54, 55, 57: optional meaning search (fake embeddings server; falls back to words); scored question set (`npm run eval`: measured 31 of 40 right, 0 wrong answers, 9 handed to a person, words only, stand-in model); "this answer was wrong" review list; knowledge gaps grouped, and an article from an answered ticket; tone, never-say and always-a-person rules checked in code; injection test set of 15 attacks; a second model shape (chat completions, covers local servers). Proof: `tests/quality.test.ts`, `tests/eval.test.ts`.
- February tasks 56, 58, 59, 60: licence files and code of two open desks read through the GitHub API (`docs/STATE-OF-THE-ART.md` section 3a); `docs/writing-articles.md`; `docs/use-cases/software-support.md`; `docs/blog/how-we-score-answers.md`. **February is complete.**
- March tasks 61, 62, 63, 64, 72: teams; routing rules (channel, words, tag, email domain, name; team, person, tag, priority) run on every customer message and never take a ticket from whoever has it; round-robin and least-busy assignment; business hours with time zone and holidays, right across daylight saving changes; the rule log. Proof: `tests/routing.test.ts`, `tests/hours.test.ts`. No screen for teams, rules or hours yet (API only).
- March tasks 65 to 71: reply-time and resolve-time targets in business time with a warning before a miss; escalation of unanswered tickets; hand-off with reason, summary and facts gathered; the AI steps back for an upset customer, a request for a person, or a listed topic; an out-of-hours line that names the next opening and no reply time; suggested tag, priority and team that a person accepts; a satisfaction question that is a draft until a person sends it. Proof: `tests/targets-handoff.test.ts`. A once-a-minute timer in the server runs the warnings and escalation; the timer itself (not its logic) is untested.
- March tasks 73 to 76 and the March screens: `docs/routing-and-hours.md`, `examples/two-teams/` with a loader and a test, `docs/use-cases/clinic.md`, `docs/blog/when-the-ai-should-step-back.md`. Teams, rules, hours and targets can be set on the Setup tab; a ticket shows its hand-off box, targets, suggestion and rule log. Walked in a browser: a team and a rule made on Setup, a simulated email routed, assigned in turn, tagged, with a suggestion and a target shown. **March is complete.**
- April tasks 77 to 92 (email): connect a mailbox by IMAP and SMTP (tested against local test mail servers, with a real fetch and a real send); threading by mail headers with a subject fallback; attachments in and out with limits; cleaned HTML shown in a sealed frame; quoted text and signature trimming; signatures per person and team; bounce and complaint handling; one-click unsubscribe headers and link; copies and reply-all (never to a stranger); automatic mail and loops never answered; an acknowledgement that needs a standing yes for its exact words; send later and undo. `docs/email.md`, `examples/forwarding/`, `docs/use-cases/freelancer.md`, `docs/blog/the-same-email-cannot-go-twice.md`. Proof: `tests/email-threads.test.ts`, `tests/email-out.test.ts`, `tests/example-forwarding.test.ts`. **April is complete.**
- May tasks 93 to 96 and 102 to 104: a record of how each person agreed to be texted (the door refuses a text with no record); 60 stop, start and ordinary messages read correctly; one confirmation of a stop request with a standing yes; opting back in by texting START (staff cannot opt anyone in); an opt-out view and opting out by hand with a reason; quiet hours in the customer's time zone; text length counted in parts with a limit; no path to text a list; phone numbers read by country. Proof: `tests/texting.test.ts`, `tests/optout-set.json`.
- May tasks 97 to 101 and 105 to 108: the channel plug-in shape (check, read, send, answer) with everything else shared above it; the text carrier moved onto it; a WhatsApp plug-in tested against a fake provider, with the provider's 24 hour reply rule; delivery status on each message; pictures in and out of texts through signed links; `docs/texting.md`, `examples/text-desk/`, `docs/use-cases/repair.md`, `docs/blog/stop-means-stop.md`. Proof: `tests/channels.test.ts`, `tests/example-text-desk.test.ts`. **May is complete.**
- June tasks 109 to 113, 119, 120: actions in other systems as typed proposals that run only on a person's yes, once (order lookup, refund, change of contact details, a builder's own action); a signed connector to an outside system; a lookup proposed when a customer names an order; outgoing webhooks; custom fields on customers, usable in saved replies; limits per action by sum and by count per day. Proof: `tests/actions.test.ts` (against a fake outside system).
- June tasks 114 to 118 and 121 to 124: form filling (upload a PDF form, link its blanks once, fill from the ticket with no model call and a report of where each value came from, blanks with no value left blank and listed, the filled form attached to a draft that waits for a yes); `docs/actions.md`; `examples/returns/` with a made-up order system that was run as a real process against the real connector; `docs/use-cases/warranty.md`; `docs/blog/form-filling-inside-a-support-reply.md`. Task 118 (Word forms through the sibling FormFill project) is closed by a line in `KNOWN_ISSUES.md`: that project is not published, so Word forms are not supported. Proof: `tests/forms.test.ts`, `tests/example-returns.test.ts`. **June is complete.**
- July tasks 125 to 140 (analytics): honest resolution counts (confirmed, went quiet, came back, with the window set by the reader); reply and resolve times by channel, team and week as middle and nine-in-ten values; repeat contacts per customer; a tidy event export with no personal details; four analysis notebooks in Python (survival analysis and time-varying Cox with lifelines, mixed models with statsmodels, effect estimation with refutation tests with DoWhy) that **recovered all ten effects planted in made-up data**, including not reporting a placebo; topics by shared words; a label on every chart, enforced; a Reports tab; model cost from recorded token counts with no built-in prices; review of AI answers by sample. `docs/reading-support-data.md`, `docs/use-cases/churn-signals.md`, `docs/blog/silence-is-not-a-resolution.md`, `docs/analytics/report-example.md`. Proof: `tests/reports.test.ts`, `tests/analytics-notebooks.test.ts` (skipped where the Python libraries are not installed; see `analytics/README.md`). Also changed: a closing thank-you in the website chat now gets a fixed line, not a search and a hand-off. **July is complete.**
- August tasks 141, 142, 143, 149: four roles with one rule table (an address with no rule is refused for everyone; a test checks every address has one, and a 31-row matrix checks each role); people on an account; two-step sign-in with standard codes and one-time recovery codes; single sign-on by OpenID Connect, tested against a local identity server including eleven kinds of forged or misdirected sign-in; idle time-out, sign out everywhere, allowed networks. Proof: `tests/roles.test.ts`. No screen for people, two-step sign-in or single sign-on yet (API only).
- August tasks 144 to 148, 150, 152: the audit trail is a chain of hashes with a check and an export (a changed, removed or blanked row is found and named); retention deletes finished conversations after the time an account sets, never an open one; one person's data can be exported, or deleted from every table with a receipt, and an opt-out outlives the deletion as a one-way mark; card numbers, bank account numbers, United States social security numbers and card security codes are removed before a message is stored and again before any model call; keys for outside services are stored encrypted and no staff address gives them back; the wall test names a new table that was added without row rules (`tests/privacy.test.ts`, `tests/wall.test.ts`).
- August task 151: a threat model and a review of every public address (`docs/security/review.md`), written by the build session and not independent. Nineteen findings: eight fixed in code with a test each (framing and script rules for the desk, body size on public addresses, plain error answers, a read limit on chat, equal sign-in timing, the audit chain, hiding card numbers, channel intake limited to two request kinds), three handled with stated limits, two accepted, six left open and listed. A test fails if a public address is added that the review does not list.
- August tasks 153 to 156, and August is complete (141 to 156): a guide for running many client accounts (`docs/many-accounts.md`), with a command that makes a new empty account and its owner (`scripts/new-account.mts`) and a way for anyone to change their own password; a plain statement of what the privacy tools do and do not do, with no claim of compliance (`docs/privacy.md`); a use case for a regulated team (`docs/use-cases/regulated.md`); a blog draft on the wall and its test (`docs/blog/the-wall-between-accounts.md`). 156 of 200 tasks are ticked.
- September tasks 157 to 159: a public API at `/api/v1` with keys per account (made in the desk, shown once, stored as a hash, `read` and `write`). Twelve addresses: list and read conversations, messages, customers and articles; create and replace articles; file a customer's message from another system (safe to retry by `external_id`); add an internal note; leave a draft. No address sends to a customer, and a test holds that. The description file (`docs/api/openapi.json`, OpenAPI 3.0) and the reference page are built from the server's own list by `npm run api-docs`; a test fails if they drift, checks the file with an OpenAPI validator, and makes every described call for real, checking each answer against its described shape (`tests/public-api.test.ts`).
- September task 160: a written study of an optional auto-send mode (`docs/decisions/auto-send.md`). Nothing was built. It recommends not building it now, and says what limits, shadow run and tests would be needed first. The decision is the owner's.
- September task 161: the chat script takes options on its tag (colour with readable text, left or right, heading, greeting, labels in English, Spanish, French or German, or following the browser), and the chat also exists as a plain page with no script at `/c/<chat key>` for a link in an email or a site that allows no outside script. Walked in a browser and held by `tests/chat-options.test.ts`.
- September task 162: a business's own server can vouch for a signed-in chat visitor with a signed token (`docs/chat-identity.md`). The desk marks that chat "Signed in as ..." and any other chat with a typed email as "not checked". A checked visitor's chat is tied to the person, and can be read only with a valid token. Twelve kinds of forged, edited, expired or wrong-account token are refused with nothing filed (`tests/chat-identity.test.ts`). The screen for making the secret was not walked in a browser.
- September tasks 163 to 166: importers for history in the Zendesk, Intercom and Chatwoot shapes and for a mailbox file (`docs/importing.md`, `src/server/importers.ts`, made-up files in `examples/import/`). An import keeps dates, who said what, internal notes, tags and customers; it sends, drafts and alerts nothing; a second run files nothing; imported open tickets do not set off reply-time warnings. From the Setup screen (look first, then import) or by command for large files. Not run on an export from a real account of any of those products (`tests/importers.test.ts`).
- September task 167: a JavaScript client for the public API in one file with no dependencies (`clients/js/`), with types. Every method runs against a real server in `tests/client.test.ts`, and a test checks it has a method for every address in the API description. It has no way to send. Not published to a package registry.
- September task 168: a tool server (`tools/inbox-mcp.mjs`, Model Context Protocol over standard input and output, no dependencies) with seven tools: list and read conversations, find a customer, list and read articles, leave a draft, add a note. No tool sends or changes an article. Tested by starting it and talking to it with a scripted client, including a planted message that orders the AI to send (`tests/tool-server.test.ts`). Not connected to a real AI app.
- September tasks 169 to 172, and September is complete (157 to 172): the guide `docs/build-on-inbox.md`; a custom channel in one 74-line file, loaded at start by `INBOX_PLUGINS` (`examples/custom-channel/`, `src/server/plugins.ts`, `tests/example-custom-channel.test.ts`, also started for real once and seen to load and to refuse an unsigned request); the agency use case; the blog draft on moving off a paid desk. 172 of 200 tasks are ticked.
- October task 175: database migrations (`src/server/migrations.ts`). A new database is built, and a database made by any earlier copy is upgraded, in numbered steps, each in one transaction. Tested by upgrading the schema of the very first commit (13 tables, with rows) and comparing every column, rule and index with a new database: the same. A failed step changes nothing; a database from a newer copy is refused untouched. The schema file is now frozen by a fingerprint test: a change is a new step.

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

- October: a real Postgres server behind the same code (set `DATABASE_URL`), proven by running the whole test suite against a local Postgres 17 server; then 174 (job queue), 176 (backup and restore), 178 (health, metrics, logs), 182 (upgrade guide), 173 (Docker files: cannot be run here, there is no Docker on this machine), 179 to 181 (languages, accessibility, phone layout), 177 (load test), 183 to 186 (docs).

## Skipped because they need a key, a carrier or the owner

- No task has been skipped outright. These were done against fake or local test servers only, and need the owner's key, mailbox or carrier to be proven for real:
  - the tool server (168): tested with a scripted client only, never with a real AI app;
  - the importers (163 to 166): proven on made-up files in each product's published shape, never on an export from a real account;
  - the model call in both shapes (tasks 5, 49, 57), meaning search (47), the injection set against a live model (55), suggestions from a model (69);
  - the eval score (50) is for the stand-in model and word search; run `npm run eval` with a key to measure a real model;
  - the mailbox connection (77) and everything that sends email (79, 82 to 88): proven against local test mail servers with no encryption, never against a real mail provider;
  - text sending, delivery reports and pictures (98, 100, 101): run against a fake carrier server only;
  - actions (109 to 113): run against a fake outside system only; no real shop or billing system has been connected;
  - form filling (114 to 117): proven on a form built for the tests, not on real-world forms;
  - Word forms (118): not built; the sibling FormFill project it was to come from is not published;
  - the analysis notebooks (129 to 132): run on made-up data with planted effects, never on real support data; they need Python libraries that are not part of `npm install`;
  - model cost (136): token counts are read from a fake model server's replies; no real bill has been compared;
  - single sign-on (142): proven against a local identity server written for the tests, not against a real identity provider;
  - the WhatsApp plug-in (99): written from the provider's published shapes and run against a fake provider only.

## Notes for whoever continues

- Laptop rule: one job at a time, `nice -n 10` on installs and tests, check `uptime` first.
- Never send a real email or text. Never create a public repo. No long dashes anywhere; `npm run scan` enforces it.
- The parent engine is read-only reference; see `docs/PROVENANCE.md`.
