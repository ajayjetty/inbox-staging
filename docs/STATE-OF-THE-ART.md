# State of the art: customer service and helpdesk software

Researched 2026-11-21 by web search. Rules for this file:

- Every fact has a link. Where a fact comes from a third party and not the vendor, it says "secondary source".
- Where something could not be checked, it says "unknown".
- No number here is ours. Prices and counts change; check the linked page before relying on one.
- Nothing here was tested by us. This is reading, not hands-on comparison.

## 1. What the category looks like in late 2026

Three things define the top of the market today.

1. **A shared inbox across channels.** One list of conversations from chat, email, text and social, with assignment, notes and status. Every product below has this.
2. **An AI agent that answers and resolves on its own, billed by outcome.** The leading paid products charge per resolved conversation, on top of seats.
3. **A copilot for the human agent.** Draft replies, summaries and suggested answers inside the inbox, usually a per-seat add-on.

Money is flowing to the AI agent layer. Decagon raised 250 million dollars at a 4.5 billion dollar valuation in January 2026 ([Bloomberg](https://www.bloomberg.com/news/articles/2026-01-28/ai-customer-support-startup-decagon-valued-at-4-5-billion)). Sierra raised 950 million dollars in May 2026 at a valuation above 15 billion dollars ([Built In](https://builtin.com/articles/sierra-raises-950m-15b-valuation-20260505)). One blog reports a Salesforce purchase of Intercom's Fin agent in June 2026; that is a single secondary source and is **unverified** here.

## 2. Paid products

| Product | AI agent pricing found | What a "billable event" is | Source |
|---|---|---|---|
| Intercom Fin | 0.99 dollars per outcome, on top of the platform subscription | A resolution: no further help is asked for after the last AI answer. Charged once per conversation. A customer asking for a person is not billed | [Intercom help](https://www.intercom.com/help/en/articles/8205718-fin-resolutions), [Stripe case study](https://stripe.com/customers/intercom-pricing) |
| Zendesk AI agents | Per automated resolution. Each plan includes a baseline; more is bought in advance or billed as overage. Official per-resolution price: **unknown** (a secondary source estimates 1.50 to 2.00 dollars) | An issue resolved by a bot, an email or web form autoreply, or an article recommendation with no live agent | [Zendesk help](https://support.zendesk.com/hc/en-us/articles/5352026794010-About-automated-resolutions-for-AI-agents), [Zendesk newsroom](https://www.zendesk.com/newsroom/articles/zendesk-outcome-based-pricing/), secondary: [Richpanel](https://www.richpanel.com/learn/zendesk-ai-agents-guide) |
| Salesforce Agentforce | 2 dollars per conversation, or Flex Credits: 500 dollars per 100,000 credits, 20 credits per action | A conversation, or an action | [Salesforce pricing](https://www.salesforce.com/agentforce/pricing/), [Salesforce on Flex Credits](https://www.salesforce.com/blog/flex-credits/) |
| Freshdesk Freddy AI Agent | 49 dollars per 100 sessions for new purchases after 13 Nov 2025; an older rate of 100 dollars per 1,000 sessions still shows on some pages. Copilot 29 dollars per agent per month | A session: one unique interaction; for email, each AI response is a session | [Freshworks pricing](https://www.freshworks.com/freshdesk/pricing/), [Freshworks FAQ](https://crmsupport.freshworks.com/support/solutions/articles/50000004664-ai-agent-and-chatbot-sessions-faqs) |
| Help Scout AI Answers | 0.75 dollars per resolution, on top of seats | A chat session that ends without human help; one per conversation | [Help Scout docs](https://docs.helpscout.com/article/1746-ai-resolutions-pricing) |
| Decagon, Sierra | **Unknown.** No public price list was found | Unknown | n/a |
| Front, Gorgias, Kustomer, Ada, HubSpot Service Hub | **Not researched in this pass** | Unknown | n/a |

What the paid leaders share, from the pages above:

- The AI agent answers and **sends on its own**. The human is the fallback, not the gate.
- A "resolution" is mostly defined by silence: the customer did not ask again. Intercom and Help Scout both define it that way (links above). Silence is also what an unhappy customer who gave up looks like. None of the pages read here describes how that case is told apart: **unknown**.
- AI is an added bill on top of seats, tied to volume. A secondary analysis notes this makes cost hard to budget ([eesel on Help Scout](https://www.eesel.ai/blog/helpscout-ai-resolutions-pricing); the author sells a competing product).

## 3. Open-source products

| Project | License | What it is | AI | Source |
|---|---|---|---|---|
| Chatwoot | MIT for the core. An `enterprise/` folder has its own commercial license (secondary source) | Shared inbox across web chat, email, social and messaging apps, with a help center | "Captain" AI agent. Its code is under the commercial `enterprise/` licence (checked, see 3a) | [Repo](https://github.com/chatwoot/chatwoot), secondary: [eesel](https://www.eesel.ai/blog/chatwoot-pricing), [dev.to teardown](https://dev.to/beton/chatwoot-pricing-teardown-2026-a7g) |
| Zammad | AGPL-3.0 (secondary source) | Ticketing over chat, email, phone and social | Unknown | [selfhosting comparison](https://dev.to/selfhostingsh/helpdesk-1681) |
| FreeScout | AGPL-3.0 (secondary source) | Lightweight email-first shared inbox | Unknown | same comparison, [FreeScout](https://freescout.net/blog/open-source-helpdesk-system/) |
| osTicket | GPL-2.0 (secondary source) | Long-established ticket system | Unknown | same comparison |
| Libredesk | AGPL-3.0 (checked, see 3a) | Single binary support desk: live chat and email. Go and Vue | Yes: assistants, a knowledge base and tools appear in its code (see 3a) | [Repo](https://github.com/abhinavxd/libredesk) |
| Helper (antiwork) | MIT per README copies; the original LICENSE file was **not opened by us** | AI answers from your docs over chat and email, with a dashboard for escalation to a person | Built in | [Repo](https://github.com/antiwork/helper) |
| UVdesk, Helpy, Papercups | License and current state: **unknown** (not confirmed in this pass) | Helpdesks; Papercups was an open Intercom alternative | Unknown | n/a |

### 3a. What reading the code showed (2026-11-21)

Read through the GitHub API on 2026-11-21. This is a narrow reading: licence files, repository facts, code search counts, and the method names of one file. It is not an audit, and "no match" in a search does not prove a thing is absent.

**Chatwoot** ([repo](https://github.com/chatwoot/chatwoot))

- The root [LICENSE](https://github.com/chatwoot/chatwoot/blob/develop/LICENSE) says: content under `enterprise/` is under `enterprise/LICENSE`; the rest is MIT. The [enterprise licence](https://github.com/chatwoot/chatwoot/blob/develop/enterprise/LICENSE) says that software may only be used in production with a valid Chatwoot Enterprise subscription. This settles the dispute in the table above about the licence terms.
- The Captain AI code is under `enterprise/`: a code search for "Captain" limited to that folder returned 382 matches, including [`enterprise/app/jobs/captain/conversation/response_builder_job.rb`](https://github.com/chatwoot/chatwoot/blob/develop/enterprise/app/jobs/captain/conversation/response_builder_job.rb). So Captain falls under the enterprise licence, not MIT.
- That job builds the assistant's response and has methods that create an outgoing message and hand the conversation to a person (`create_outgoing_message`, `create_handoff_message`, `bot_handoff!`). We saw no step in it that waits for a person's approval before the assistant's message is created. We read method names only, so whether an approval mode exists elsewhere is **unknown**.
- A code search for "ROW LEVEL SECURITY" returned 0 matches; "Current.account" returned 83 matches under `app/controllers`. So accounts appear to be kept apart in application code, not by database row rules. That is a common design and not a flaw in itself.
- Repository facts from the API: 40,298 stars, last push 2026-11-20.

**Libredesk** ([repo](https://github.com/abhinavxd/libredesk))

- Licence AGPL-3.0 (from the API). 3,189 stars, last push 2026-11-14.
- It has AI: [`internal/ai/ai.go`](https://github.com/abhinavxd/libredesk/blob/main/internal/ai/ai.go) describes itself as integrating with OpenAI-compatible providers, with completions and embeddings, and [`schema.sql`](https://github.com/abhinavxd/libredesk/blob/main/schema.sql) has tables named `ai_assistants`, `ai_knowledge_base`, `ai_tools` and `ai_faq_suggestions`. Whether its assistant sends on its own or waits for a person: **unknown** (not read).
- A code search for "ROW LEVEL SECURITY" returned 0 matches, and our search of the schema for a table named after tenants, accounts or organisations found none. It looks like one workspace per install. **Unverified** beyond that search.

**Helper (antiwork)**

- On 2026-11-21 the GitHub API answered "Not Found" for `antiwork/helper`, and a search of that organisation for "helper" returned nothing. The repository may have moved, been renamed or been made private: **unknown**. Its row in the table above rests on secondary sources only.

Reading of the open shelf:

- The mature projects (Zammad, FreeScout, osTicket, Libredesk) are copyleft. A company that wants to build a closed product on top cannot simply take them.
- Chatwoot's core is MIT, but its AI agent is under a commercial licence. We could not find a second permissive desk with AI that we could verify.
- In what we read, neither Chatwoot nor Libredesk enforces the wall between accounts in the database, and Chatwoot's assistant creates its own outgoing messages. Whether either can be set to hold every AI message for a person's yes, and whether either guards against sending the same message twice, is still **unknown**.

## 4. The rules a desk has to respect

- **Texts (United States).** The FCC rule in force since 11 April 2025: a person can revoke consent by any reasonable means; the sender cannot insist on set keywords; the request must be honoured within a reasonable time, at most 10 business days. The words stop, quit, end, revoke, opt out, cancel and unsubscribe are named as clear revocations. One confirmation text is allowed. Part of the rule (revocation across all of a sender's message types) was delayed by waiver, and further changes are proposed, so the current order must be checked. Sources: [Federal Register](https://www.govinfo.gov/content/pkg/FR-2024-03-05/html/2024-04587.htm), [Nixon Peabody on the delay](https://nixonpeabody.com/insights/alerts/2025/04/11/fcc-partially-delays-new-tcpa-consent-revocation-rules), [Carlton Fields](https://www.carltonfields.com/insights/publications/2025/mastering-the-new-tcpa-opt-out-regulations).
- **Email.** Google's sender guidelines: senders of more than 5,000 messages a day must support one-click unsubscribe on marketing and subscribed mail (`List-Unsubscribe` plus `List-Unsubscribe-Post: List-Unsubscribe=One-Click`, RFC 8058), honour requests within 48 hours, and keep reported spam under 0.3 percent. Transactional mail is excluded. Sources: [Google sender guidelines](https://support.google.com/a/answer/81126), [Google FAQ](https://support.google.com/a/answer/14229414).
- This file is not legal advice. Other countries' rules were not researched: **unknown**.

## 5. AI and data libraries behind enterprise support work

Each row names a library, the support use case it fits, and the proof that it is real. "Proof" here means the library's own documentation or a published case, not a test by us.

| Use case | Method | Library | Proof |
|---|---|---|---|
| What drives **time to resolution** and **time to churn** over months, when many tickets are still open or many customers have not left yet | Survival analysis with censoring; Cox regression | `lifelines` (Python) | Its docs describe right-censoring for events such as churn that have not happened yet ([lifelines quickstart](https://lifelines.readthedocs.io/en/stable/Quickstart.html)) |
| The same, when the drivers **change during the customer's life** (plan changes, a bad month of support, a hand-off) | Cox model with time-varying covariates, long start/stop format | `lifelines.CoxTimeVaryingFitter` | [lifelines docs](https://lifelines.readthedocs.io/en/stable/Time%20varying%20survival%20regression.html). Limit stated there: predicting forward is not simple because future values are unknown |
| **Repeat contacts** per customer over time: is this customer's contact rate rising, after allowing for the customer's own baseline | Linear mixed effects models for repeated measures | `statsmodels` MixedLM | Docs say the models are for longitudinal designs with many observations per subject ([statsmodels](https://www.statsmodels.org/devel/mixed_linear.html)). Limits stated there: no crossed random effects, equal error variance |
| Did a change (a new article, a new macro, a faster first reply) **cause** fewer repeat contacts, or does it only move with them | Causal graphs, effect estimation and refutation tests | `DoWhy` (PyWhy) | Refutation API: random common cause, dummy outcome, subsampling ([DoWhy](https://py-why.github.io/dowhy/main/user_guide/intro.html), [paper](https://arxiv.org/pdf/2011.04216)). Its docs warn that passing refutations does not prove the graph |
| **What are people writing in about**, with no labels to start from | Topic modelling on embeddings | `BERTopic` | GitHub's customer success team built an internal tool on BERTopic with HDBSCAN clustering, without training on customer data ([ZenML case write-up](https://www.zenml.io/llmops-database/ai-powered-customer-feedback-analysis-at-scale), secondary). Telekom Srbija sorted customer emails into 12 topics in production ([arXiv 2502.19115](https://arxiv.org/abs/2502.19115v2)) |
| Topic models per account | Same | Same | Fin's research notes that support messages are short and noisy and each customer needs its own topic model ([fin.ai research](https://fin.ai/research/?p=528)) |
| **Routing** a ticket to the right queue and suggesting a reply | Ranking with deep networks | Uber's COTA (a paper, not a library we can install) | [arXiv 1807.01337](https://arxiv.org/pdf/1807.01337) |
| **Form filling inside a support workflow** (a refund form, a warranty claim, a change of address) from facts already in the conversation | Fill named form fields, flatten, keep a report of where each value came from | `pdf-lib` (JavaScript, MIT) | Its feature list includes create, fill and flatten forms; it cannot modify encrypted files ([pdf-lib](https://www.npmjs.com/package/pdf-lib)) |
| Word forms | Templating | `docxtemplater` | License: **unknown** (not confirmed in this pass). The sibling FormFill project is the planned source |
| Answer search over the knowledge base | Word search plus vector search | `pgvector` (Postgres) | License: **unknown** in this pass (check the repo). The parent engine merges word and meaning search by rank |
| Checking that an answer is supported by the source it cites | Faithfulness scoring | `Ragas` | Definition of its faithfulness metric: **unknown** in this pass (not opened) |

Honest limits of this section:

- Correlation over support data is easy to compute and easy to misread. A customer who contacts support often may churn more, or may simply be a heavier user. The methods above (censoring, per-customer baselines, refutation tests) exist for that reason. Inbox will label every such chart "moves together, not proven cause" unless a refutation step was run.
- We found no public, sourced benchmark that says which of these methods predicts churn best from support data: **unknown**.

## 6. Where Inbox starts from

From the parent engine (not yet proven in this repo; proving it is the first build task):

- Website chat that answers from the business's own knowledge, email in, text in and out, one conversation list.
- One door for every outgoing message: a person's yes is required, opt-outs are read strictly (a failed read sends nothing), one person at a time.
- A send-once ledger: a claim is written before sending, so the same message to the same person cannot go twice.
- A wall between accounts enforced by database row rules.

## 7. The gap list

Gaps in the market that Inbox can fill (G), and gaps in Inbox against the market (I).

**G. What the market leaves open**

1. G1. **A permissive, finished AI desk.** Mature open desks are copyleft, and the one large MIT desk keeps its AI agent under a commercial licence (section 3a). A plain MIT desk with its AI included, that runs in one command, is rare.
2. G2. **A person's yes as the default, proven by a test.** The paid leaders send on their own and bill for it. A desk where nothing leaves without a yes, with the test in the repo, is a different promise for regulated and careful teams.
3. G3. **Send-once and opt-out as code, not policy.** Stated plainly, tested, and visible in the audit trail.
4. G4. **Honest resolution counting.** Silence is not proof of a happy customer. Count "confirmed resolved", "went quiet" and "came back within N days" separately.
5. G5. **No per-resolution bill.** The builder brings their own model key or a local model, and can see the cost per conversation.
6. G6. **A demo with no key.** A stand-in model so anyone can try the whole flow in a minute.
7. G7. **Longitudinal analysis built in.** Repeat contacts, time to resolution and churn signals over months with the methods in section 5, labelled honestly.
8. G8. **Form filling inside the reply.** Fill the business's own form from the conversation and attach it for a yes.
9. G9. **The wall between accounts on by default with a test,** so an agency can host many clients on one install.

**I. What Inbox lacks against the leaders today**

1. I1. Channels: no WhatsApp, social messaging or voice. Only web chat, email and text.
2. I2. No ticket fields, SLAs, business hours, routing rules, macros or teams yet.
3. I3. No help center site for the public; the knowledge base is internal to the answerer.
4. I4. No reporting beyond counts.
5. I5. No single sign-on, roles beyond owner, or data export and deletion tools.
6. I6. No actions in other systems (refund, order lookup) with approval.
7. I7. No app marketplace, no public API or webhooks.
8. I8. No mobile app.
9. I9. Languages: unknown how well the answerer does outside English.
10. I10. No measured answer quality. There is no test set and no score yet.
11. I11. None of the copied paths is proven working. That is task 1.
