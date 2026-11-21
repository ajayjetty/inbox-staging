# Inbox beside other desks

**How to read this page.** Every statement about another product comes from `docs/STATE-OF-THE-ART.md`, where each has its source and the date it was read (2026-11-21). Where that file says "unknown", this page says **unknown**. Products change; check their own pages before deciding anything. Nothing here was measured by running the other products.

Statements about Inbox are about the code in this repository, and each names the test that holds it. Inbox has not been used by a real team (`KNOWN_ISSUES.md`), and the others have been used by many. That is the largest difference on this page and it is not in any table.

## How the AI is allowed to speak

| | Who sends an AI-written message | Source or proof |
|---|---|---|
| Intercom Fin, Zendesk AI agents, Salesforce Agentforce, Freshdesk Freddy AI Agent, Help Scout AI Answers | The AI answers and sends on its own; a person is the fallback | Their own help and pricing pages, as linked in `STATE-OF-THE-ART.md` section 2 |
| Chatwoot (Captain) | A job builds the assistant's reply and creates the outgoing message. No approval step was seen in the one file read. Whether an approval mode exists elsewhere: **unknown** | Section 3a |
| Libredesk | It has AI assistants and a knowledge base. Whether its assistant sends on its own: **unknown** | Section 3a |
| **Inbox** | By email, text and messaging channels: only a person, pressing Send on words they can see. On website chat, by default, an answer built only from the account's live articles is shown to the visitor on the page; an account can make that wait for a person too. Two fixed texts (an acknowledgement and a stop confirmation) go on one standing approval of their exact words | `tests/no-send-without-yes.test.ts`, `tests/webchat.test.ts`, `tests/email-out.test.ts` |

## Licence, and what you may build on it

| | Licence | AI under the same licence? | Source |
|---|---|---|---|
| Chatwoot | MIT for the core; an `enterprise/` folder under a commercial licence that needs a subscription for production use | No: the Captain AI code is in `enterprise/` | Section 3a (licence files read) |
| Zammad | AGPL-3.0 (secondary source) | **Unknown** | Section 3 |
| FreeScout | AGPL-3.0 (secondary source) | **Unknown** | Section 3 |
| osTicket | GPL-2.0 (secondary source) | **Unknown** | Section 3 |
| Libredesk | AGPL-3.0 (from the repository) | Yes, in the same repository | Section 3a |
| Helper (antiwork) | MIT per secondary sources; the repository could not be found on the day it was looked for | **Unknown** | Section 3a |
| The paid products | Not open source | n/a | Section 2 |
| **Inbox** | MIT, all of it, AI included. No installed package is copyleft | Yes | `LICENSE`, `docs/licences.md`, `tests/licences.test.ts` |

## What the AI costs

| | Price found | What is billed | Source |
|---|---|---|---|
| Intercom Fin | 0.99 dollars per outcome, on top of the subscription | A resolution: no further help asked for after the last AI answer | Section 2 |
| Zendesk AI agents | Per automated resolution; official price **unknown** | An issue resolved with no live agent | Section 2 |
| Salesforce Agentforce | 2 dollars per conversation, or credits | A conversation, or an action | Section 2 |
| Freshdesk Freddy AI Agent | 49 dollars per 100 sessions for new purchases after 13 November 2025 | A session | Section 2 |
| Help Scout AI Answers | 0.75 dollars per resolution, on top of seats | A chat session that ends without human help | Section 2 |
| Decagon, Sierra | **Unknown**: no public price list was found | **Unknown** | Section 2 |
| **Inbox** | Nothing to Inbox. You pay your own model provider for what you use, or run a local model, or use none | Each model call is counted per account, with its size | `tests/reports.test.ts` (model cost) |

Several of those products count a "resolution" by silence: the customer did not ask again. Inbox's reports keep "confirmed" (the customer said it was sorted, or rated it) apart from "went quiet", and show both (`tests/reports.test.ts`).

## Keeping one business's data from another

| | How accounts are kept apart | Source or proof |
|---|---|---|
| Chatwoot | In application code, as far as a code search showed (no database row rules were found). A common design, and not a flaw in itself | Section 3a |
| Libredesk | Looks like one workspace per install. **Unverified** beyond a search | Section 3a |
| The paid products | **Unknown** (not researched) | n/a |
| **Inbox** | Row rules in the database itself, forced, on every table that holds account data; the app's role cannot switch them off; the server proves it at every start. A table added without rules fails the tests | `tests/wall.test.ts`, `src/server/db.ts` |

## What Inbox does not have, that others do

From the gap list in `STATE-OF-THE-ART.md` section 7 and `KNOWN_ISSUES.md`. This list is the honest half of the page.

- **Users.** No team has run Inbox for real. Every other product on this page has been used at scale.
- **Channels.** Website chat, email, text, and a WhatsApp plug-in proven only against a fake provider. No social networks, no voice, no marketplace inboxes. Chatwoot covers many more channels (section 3).
- **A mobile app.** The desk has a phone-sized layout in a browser and nothing more.
- **Connectors to named shop, billing and order systems.** There is one generic connector you write the other side of.
- **Search that understands meaning** out of the box. It is by words unless you add an embeddings server.
- **A hosted service.** You run it.
- **An independent security review, a compliance certificate, an uptime record.** None.
- **Automatic sending.** On purpose (`docs/decisions/auto-send.md`).
- **Proof against a real model, mail provider, carrier or sign-in system.** Each is tested against a local stand-in only (`STATUS.md`).

## Not researched

Front, Gorgias, Kustomer, Ada, HubSpot Service Hub, UVdesk, Helpy and Papercups are named in the research file as not researched or unconfirmed. They are left out here rather than guessed at.
