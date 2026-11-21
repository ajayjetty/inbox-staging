# Provenance: what came from the parent engine

Inbox reuses the conversation, send and channel parts of a private parent engine. No git history was copied. The files were read at the parent's main branch on 2026-11-21 and carried over by hand, because each depended on the parent's record store, schema library and settings. "Carried over" below means the logic and the rules are the parent's; the code was rewritten onto plain SQL behind the account wall. Every real name, host and address in the originals was left behind; `npm run scan` checks the result.

| Parent file | What was kept | What changed or was dropped | Here |
|---|---|---|---|
| `server/sendDoor.ts` | One door; a typed yes; strict opt-out read (a failed read sends nothing); one person at a time | Cut to one kind of yes (a signed-in person pressed Send on a draft). The yes is checked against the draft row and the exact words. Campaign, schedule, booking and staff-mail paths dropped | `src/server/sendDoor.ts` |
| `server/sendLedger.ts` | Claim before send on a unique key; refusals can be retried up to a limit; "no ledger, no send"; the wording of skipped outcomes | The key also holds the customer message being answered | `src/server/sendLedger.ts` |
| `server/optOuts.ts` | Strict read; matching by lower-cased address and normalised phone | Reads a plain table. Plain-language opt-out patterns are new | `src/server/optOuts.ts` |
| `server/customerChats.ts` and `server/routers/customerChats.ts` | One conversation per person per channel; start-or-find without duplicates; visitor key rule; prompt tail; the list with unread state | Plain SQL; the router became `api.ts` and `desk.ts` | `src/server/conversations.ts`, `desk.ts`, `api.ts` |
| `server/samChat.ts` | Answer only from facts, never guess, hand to a person; message length limit; per-visitor and per-day limits; visitor can read only their own thread | The assistant's name, lead capture and booking actions dropped. Facts come from knowledge articles with a named source | `src/server/inbound.ts`, `answerer.ts`, `model.ts`, `rateLimit.ts` |
| `server/emailInbox.ts` | Signed forwarding address per account; sender key; HTML to text; "why not answered" rules for automatic mail; reply subject | The automatic emailed answer was **removed**: mail gets a draft, never a reply by itself. One provider's webhook replaced by a generic signed post. Report-upload path dropped | `src/server/emailAddress.ts`, `inbound.ts` |
| `server/customerText.ts`, `server/twilioInbound.ts` | Stop words; one text at a time; the carrier signature check | The parent let unsigned texts through outside production; here an unsigned text is **always refused**. The signature is computed without the carrier's library | `src/server/inbound.ts`, `optOuts.ts`, `phone.ts` |
| `server/siteEnquiry.ts` | Public form, hidden trap field, limits, staff alert | Files into the account's conversations instead of a team list | `src/server/inbound.ts` |
| `server/push.ts` | The repeat guard on alerts | The phone push carrier was **not** copied. Alerts are rows the inbox shows | `src/server/alerts.ts` |
| `client/public/widget.js` | The floating chat, the stored visitor key | Rewritten: no HTML injection of messages, no brand links, polls for a person's reply | `public/widget.js` |
| `client/src/shell/Chats.tsx` | The layout idea: list on the left, thread on the right | **Not copied.** It depended on the parent's interface library and API layer. The screen here is plain JavaScript with no build step | `public/index.html`, `app.js` |
| Tests | None | The parent had no current tests for these files. All tests here are new | `tests/` |

## New in this repo

The account wall (`db.ts`, `schema.ts`), the local catcher (`carriers.ts`), the stand-in model, drafts as rows that wait for a yes, the audit trail, word search over articles, sign-in, the demo data, and every test.
