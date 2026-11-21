# Tasks: 200, grouped by month

> **How to read the marks.** `[x]` done and counted. `[~]` built early, in a rush through the whole list: the code exists, the tick does **not** count, and the task is verified again when its version is reached. `[ ]` not done. Only V1 (tasks 1 to 24) is being worked on, and its gate has not passed. See `VERSIONS.md` and `QUALITY-AUDIT.md`.

Targets, not promises. A task is ticked only when its proof exists in the repo (a passing test, a document, or a recorded manual walk). Order inside a month is the build order. See `ROADMAP.md` for the themes and `STATUS.md` for where the build is.

Kinds: [code], [test], [docs], [example], [blog], [use case], [research].

## December 2026: Foundation, proven (1 to 24)

- [x] 1. [code] Copy the conversation, send and channel files out of the parent engine with no history, and list each in `docs/PROVENANCE.md`. Proof: the list, with what was kept, changed or dropped.
- [x] 2. [code] Scrub every real name, address, phone, account id and real-data fixture from the copied files. Proof: `scripts/scan-names.mjs` exits 0 and runs in the test suite.
- [x] 3. [code] One-command setup: `npm run demo` starts the desk with Postgres inside Node, no Docker and no keys. Proof: a clean clone starts and serves the sign-in page.
- [x] 4. [code] Made-up demo data: two accounts, customers, conversations on all three channels, knowledge articles. Proof: seed test counts rows per account.
- [x] 5. [code] Stand-in model mode so the demo runs with no key; one file (`.env`) holds the builder's own keys. Proof: test that with no key the stand-in answers and no network call is made.
- [x] 6. [test] The wall between accounts is ON by default (database row rules). Proof: `tests/wall.test.ts` shows account B reads zero of account A's rows in every table.
- [x] 7. [test] Prove website chat: a visitor asks, the answer comes from the knowledge base, the conversation appears in the list. Proof: `tests/webchat.test.ts`.
- [x] 8. [test] Prove email in: a signed forwarding address accepts mail, a bad signature is refused, the mail lands as a conversation. Proof: `tests/email-in.test.ts`.
- [x] 9. [test] Prove text in: an inbound text with a valid provider signature lands as a conversation; a bad signature is refused. Proof: `tests/text-in.test.ts`.
- [x] 10. [test] Prove the send door: no message leaves without a recorded yes from a signed-in person. Proof: `tests/no-send-without-yes.test.ts`.
- [x] 11. [test] Prove send-once: the same approved message cannot go twice, even with two requests at the same moment. Proof: `tests/send-once.test.ts`.
- [x] 12. [test] Prove opt-outs: a stop word or a plain-language request blocks later sends; a failed opt-out read sends nothing. Proof: `tests/opt-out.test.ts`.
- [x] 13. [code] Model drafts a reply for each inbound message; a person can send, edit or discard. Proof: `tests/desk.test.ts` (drafts) and a manual walk.
- [x] 14. [code] Take over: a person takes a web chat from the AI and the AI stops answering in it. Proof: `tests/desk.test.ts` (take over).
- [x] 15. [code] Local catcher for outgoing email and text, so nothing real is ever sent in demo or tests. Proof: test that with no provider key every send lands in the catcher table.
- [x] 16. [code] Audit trail: every draft, yes, send, refusal, opt-out and take-over is written with who and when. Proof: `tests/desk.test.ts` (the audit trail).
- [x] 17. [code] The inbox screen: conversation list, thread, draft box with Send, Edit, Discard, and channel labels. Proof: manual walk in a browser, recorded in `MANUAL_TEST.md`.
- [x] 18. [code] The embeddable chat script for a website, with a demo page. Proof: manual walk; test that the script only talks to its own account.
- [x] 19. [code] Site enquiry form: a public contact form files a conversation and alerts staff. Proof: `tests/desk.test.ts` (the enquiry form).
- [x] 20. [code] Staff alerts on a new conversation, behind an interface, with a local stand-in. Proof: test that an alert row is written and no outside call is made without a key.
- [x] 21. [docs] `README.md`, `MANUAL_TEST.md`, `KNOWN_ISSUES.md`, `SECURITY.md`, `CONTRIBUTING.md`, `LICENSE` (MIT). Proof: files exist; README steps followed on a clean clone.
- [x] 22. [test] Secret scan and banned-words check (no em dashes, no banned phrase) run in the test suite. Proof: the checks pass.
- [x] 23. [code] Rate limits on every public address (chat, enquiry, email in, text in). Proof: `tests/limits-and-model.test.ts`.
- [x] 24. [docs] `STATUS.md` kept current and the private backup verified PRIVATE after each task. Proof: commit history.

## January 2027: The working desk (25 to 42)

- [~] 25. [code] Ticket status: open, waiting on customer, waiting on us, solved, closed, with rules for each move. Proof: state test.
- [~] 26. [code] Assign a conversation to a person; "mine", "unassigned" and "all" views. Proof: test and manual walk.
- [~] 27. [code] Priority and due date on a ticket. Proof: test.
- [~] 28. [code] Tags, with add, remove and filter. Proof: test.
- [~] 29. [code] Internal notes that are never sent to the customer. Proof: test that a note cannot pass the send door.
- [~] 30. [code] Saved replies with fill-in fields (customer name, ticket number). Proof: test for each field and for a missing value.
- [~] 31. [code] Search across conversations by words, customer, tag and status. Proof: test on demo data.
- [~] 32. [code] Customer page: every conversation with one person across channels. Proof: test that the same email or phone joins to one person.
- [~] 33. [code] Merge two customers and merge two tickets, with an undo. Proof: test.
- [~] 34. [code] Reopen on reply: a solved ticket reopens when the customer writes again. Proof: test.
- [~] 35. [code] Collision warning: two people in the same ticket see each other; two yeses cannot send two replies. Proof: test.
- [~] 36. [code] Keyboard use for the whole queue. Proof: manual walk with no mouse.
- [~] 37. [code] Snooze a ticket until a time. Proof: fake-clock test.
- [~] 38. [code] Conversation summary by the model, shown above long threads, marked as written by the model. Proof: test with the stand-in.
- [~] 39. [code] Spam and junk marking, with a junk view. Proof: test.
- [~] 40. [docs] Guide: "A day on the desk", with screenshots from demo data. Proof: file in `docs/`.
- [~] 41. [use case] Consumer angle: a family-run shop answering order questions. Written walk-through on demo data. Proof: `docs/use-cases/shop.md`.
- [~] 42. [blog] Draft: "Why nothing leaves our desk without a yes". Proof: `docs/blog/` draft.

## February 2027: Knowledge and answer quality (43 to 60)

- [~] 43. [code] Knowledge articles with title, body, state (draft, live) and versions. Proof: test.
- [~] 44. [code] Import articles from Markdown, text and PDF files. Proof: test per file kind.
- [~] 45. [code] Import articles from a web address the builder owns, with a size limit and a refusal for private addresses. Proof: test with a local page.
- [~] 46. [code] Word search over articles in Postgres. Proof: test with known questions.
- [~] 47. [code] Optional meaning search (vectors) when an embeddings key is set; falls back to words. Proof: test both modes.
- [~] 48. [code] Every AI answer and draft shows the article and passage it used. Proof: test that an answer carries a source id.
- [~] 49. [test] An answer with no supporting passage is refused and replaced by "I do not know, a person will reply". Proof: test.
- [~] 50. [test] A fixed question set (made-up business) with expected sources; the score is written to `docs/eval/`. Proof: `npm run eval` prints the score.
- [~] 51. [code] "This answer was wrong" button; wrong answers become a review list. Proof: test.
- [~] 52. [code] Knowledge gaps: questions the base could not answer, grouped, with "write an article" from a solved ticket. Proof: test.
- [~] 53. [code] Public help page listing live articles, with search. Proof: manual walk; test that drafts are not shown.
- [~] 54. [code] Tone and rules per account (what the AI may and may not say), checked in code after the model answers. Proof: test that a banned promise is caught.
- [~] 55. [test] Prompt-injection test set: text in a customer message or an article cannot change the rules or leak another customer's data. Proof: test set passes with the stand-in and is ready for a live model.
- [~] 56. [research] Read the code of two open desks to check how they gate sending and wall accounts; update the unknowns in `docs/STATE-OF-THE-ART.md`. Proof: the file, with links to the lines read.
- [~] 57. [code] Support for a second model vendor and a local model address behind one interface. Proof: test with fake servers.
- [~] 58. [docs] Guide: "Writing articles the answerer can use". Proof: file.
- [~] 59. [use case] Enterprise angle: a software company's support team with a large help center. Proof: `docs/use-cases/software-support.md`.
- [~] 60. [blog] Draft: "How we score answers, and what the score does not tell you". Proof: draft.

## March 2027: Hand-off and routing (61 to 76)

- [~] 61. [code] Teams and queues. Proof: test.
- [~] 62. [code] Routing rules: if channel, words, tag or customer field, then queue, owner, tag or priority. Proof: test per condition and action.
- [~] 63. [code] Round-robin and least-busy assignment. Proof: test.
- [~] 64. [code] Business hours and holidays per account and time zone. Proof: fake-clock test across a daylight saving change.
- [~] 65. [code] Reply-time and resolve-time targets with a warning before a miss. Proof: fake-clock test.
- [~] 66. [code] Hand-off from AI to a person: the customer is told, the person gets a summary and the facts gathered. Proof: test and manual walk.
- [~] 67. [code] The AI hands off when the customer asks for a person, is upset, or asks about a topic on the account's "always a person" list. Proof: test set.
- [~] 68. [code] Out-of-hours message on web chat, with a promise the desk can keep (no invented reply times). Proof: test.
- [~] 69. [code] Model-suggested tag, priority and queue, shown as a suggestion a person accepts. Proof: test with the stand-in.
- [~] 70. [code] Escalation: an unanswered ticket moves up after a set time. Proof: fake-clock test.
- [~] 71. [code] Customer satisfaction question after a ticket is solved, sent only through the send door. Proof: test.
- [~] 72. [code] Rule log: why a ticket landed where it did. Proof: test.
- [~] 73. [docs] Guide: "Routing and hours". Proof: file.
- [~] 74. [example] Example setup: a two-team desk (billing, technical). Proof: `examples/two-teams/` with a seed and a test.
- [~] 75. [use case] Enterprise angle: a clinic's front office (no clinical advice; always a person for anything medical). Proof: `docs/use-cases/clinic.md`.
- [~] 76. [blog] Draft: "When the AI should step back". Proof: draft.

## April 2027: Email, done properly (77 to 92)

- [~] 77. [code] Connect a mailbox by IMAP and SMTP with the builder's own settings. Proof: test against a local mail server only.
- [~] 78. [code] Threading by `Message-ID`, `In-Reply-To` and `References`, with a subject fallback. Proof: threading test set.
- [~] 79. [code] Attachments in and out with size and type limits. Proof: test.
- [~] 80. [code] Safe display of HTML mail (scripts and remote images stripped). Proof: test set of hostile mail.
- [~] 81. [code] Quoted-text and signature trimming. Proof: test set.
- [~] 82. [code] Signatures per person and per team. Proof: test.
- [~] 83. [code] Bounce and complaint handling; a hard bounce blocks later sends. Proof: test.
- [~] 84. [code] `List-Unsubscribe` and one-click unsubscribe headers on any bulk mail. Proof: header test against the published sender rules.
- [~] 85. [code] Cc and bcc, and reply-all rules. Proof: test.
- [~] 86. [code] Auto-replies and mail loops detected and never answered. Proof: test set.
- [~] 87. [code] An acknowledgement mail ("we got your message") as a template that still needs a standing yes recorded per account. Proof: test that with no standing yes nothing is sent.
- [~] 88. [code] Send later and undo send within a short window. Proof: fake-clock test.
- [~] 89. [docs] Guide: "Connecting your email and staying out of spam" (SPF, DKIM, DMARC explained with links). Proof: file.
- [~] 90. [example] Example: forwarding a support address into Inbox. Proof: `examples/forwarding/`.
- [~] 91. [use case] Consumer angle: a freelancer with one support address. Proof: `docs/use-cases/freelancer.md`.
- [~] 92. [blog] Draft: "The same email cannot go twice: how the send-once ledger works". Proof: draft.

## May 2027: Text and messaging channels (93 to 108)

- [~] 93. [code] Consent record per person and channel: how, when and what they agreed to. Proof: test.
- [~] 94. [code] Stop words and plain-language opt-out detection, with one confirmation message. Proof: test set from the published rule.
- [~] 95. [code] Opt back in ("start") and a view of everyone opted out. Proof: test.
- [~] 96. [code] Quiet hours for texts by the customer's time zone. Proof: fake-clock test.
- [~] 97. [code] A channel plug-in shape: receive, verify, send, deliver status. Proof: a fake channel built on it passes the door, ledger and opt-out tests.
- [~] 98. [code] Text provider moved onto the plug-in shape. Proof: all text tests still pass.
- [~] 99. [code] One more messaging channel on the plug-in shape, tested against a fake provider. Proof: test.
- [~] 100. [code] Delivery status (sent, delivered, failed) shown on each message. Proof: test.
- [~] 101. [code] Pictures in texts, with limits. Proof: test.
- [~] 102. [code] Long text splitting and a length warning in the draft box. Proof: test.
- [~] 103. [code] One person at a time: no bulk texting path exists. Proof: test that a list of recipients is refused.
- [~] 104. [code] Phone number formats for several countries. Proof: test set.
- [~] 105. [docs] Guide: "Texting customers lawfully" with links to the rules; says plainly it is not legal advice. Proof: file.
- [~] 106. [example] Example: appointment questions by text for a service business. Proof: `examples/text-desk/`.
- [~] 107. [use case] Consumer angle: a repair service answering by text. Proof: `docs/use-cases/repair.md`.
- [~] 108. [blog] Draft: "Stop means stop: opt-outs as code". Proof: draft.

## June 2027: Actions and forms, with approval (109 to 124)

- [~] 109. [code] Actions: a typed list of things the desk may do in other systems, each with inputs, a preview and a yes. Proof: test that no action runs without a yes.
- [~] 110. [code] Action: look up an order in an outside system (read-only), behind an interface. Proof: test with a fake system.
- [~] 111. [code] Action: prepare a refund for a yes; run once only. Proof: test with a fake system, including a double click.
- [~] 112. [code] Action: change of address or contact detail. Proof: test.
- [~] 113. [code] Outgoing webhooks for builders to add their own actions. Proof: test with a local receiver; signed payloads.
- [~] 114. [code] Form filling: upload the business's own PDF form, link its blanks to fields once. Proof: test with a made-up form.
- [~] 115. [code] Fill the form from facts in the conversation with no model call, with a report of where each value came from. Proof: test.
- [~] 116. [code] Missing values are asked for, never guessed. Proof: test that a blank stays blank and is listed.
- [~] 117. [code] The filled form is attached to a reply and held for a yes. Proof: test.
- [~] 118. [code] Word forms through the sibling FormFill project when it is published. Proof: test, or a `KNOWN_ISSUES.md` line if it is not available.
- [~] 119. [code] Customer fields (plan, order number) and custom fields per account. Proof: test.
- [~] 120. [code] Limits per action (amount, count per day) set by the account owner. Proof: test.
- [~] 121. [docs] Guide: "Adding your own action". Proof: file.
- [~] 122. [example] Example: a returns desk with a refund action and a returns form. Proof: `examples/returns/`.
- [~] 123. [use case] Enterprise angle: a warranty claims team. Proof: `docs/use-cases/warranty.md`.
- [~] 124. [blog] Draft: "Form filling inside a support reply". Proof: draft.

## July 2027: Analytics over time (125 to 140)

- [~] 125. [code] Honest resolution counts: confirmed resolved, went quiet, came back within a set number of days. Proof: test on made-up data with a known answer.
- [~] 126. [code] First reply time and time to resolution, by channel, team and week. Proof: test.
- [~] 127. [code] Repeat contacts per customer over time. Proof: test.
- [~] 128. [code] Export of the event log in a tidy long format for analysis tools. Proof: test of the file shape.
- [~] 129. [code] `analytics/` notebook: time to resolution with open tickets treated as not finished yet (survival analysis). Proof: runs on demo data; a known made-up effect is recovered.
- [~] 130. [code] `analytics/` notebook: what moves with time to churn, with drivers that change over time. Proof: same.
- [~] 131. [code] `analytics/` notebook: is a customer's contact rate rising against their own baseline (mixed models). Proof: same.
- [~] 132. [code] `analytics/` notebook: did a new article reduce repeat contacts, with refutation tests. Proof: same, and a made-up "no effect" case is not reported as an effect.
- [~] 133. [code] Topics people write about, per account, from clustering. Proof: test on demo data with planted topics.
- [~] 134. [code] Every chart carries a label: "counts", "moves together, not proven cause" or "tested for cause, see notes". Proof: test that a chart with no label fails to render.
- [~] 135. [code] Dashboard screen with the counts and trends. Proof: manual walk.
- [~] 136. [code] Model cost per conversation and per month, from recorded token counts. Proof: test.
- [~] 137. [code] AI answer review: sampled answers scored by a person, tracked over time. Proof: test.
- [~] 138. [docs] Guide: "Reading support data without fooling yourself". Proof: file with the sources from the research.
- [~] 139. [use case] Enterprise angle: a subscription company looking for churn signals in support history. Proof: `docs/use-cases/churn-signals.md`.
- [~] 140. [blog] Draft: "Silence is not a resolution". Proof: draft.

## August 2027: Enterprise controls (141 to 156)

- [~] 141. [code] Roles: owner, admin, agent, read-only, with a rule table. Proof: a test per role and action.
- [~] 142. [code] Single sign-on by OpenID Connect. Proof: test with a local identity server.
- [~] 143. [code] Two-step sign-in. Proof: test.
- [~] 144. [code] Audit trail export and a tamper check (each row carries the hash of the one before). Proof: test that a changed row is detected.
- [~] 145. [code] Retention rules: delete conversations after a set time. Proof: fake-clock test.
- [~] 146. [code] Delete a person on request, across all tables, with a receipt. Proof: test that nothing remains.
- [~] 147. [code] Export a person's data on request. Proof: test.
- [~] 148. [code] Hide personal data (card numbers, ids) before text goes to the model, and in stored text. Proof: test set.
- [~] 149. [code] Session rules: time-out, sign out everywhere, allowed networks. Proof: test.
- [~] 150. [code] Keys for outside services stored encrypted, never shown again. Proof: test.
- [~] 151. [test] A written threat model and a security review of every public address. Proof: `docs/security/review.md` with findings and fixes.
- [~] 152. [test] The wall test extended to every new table; a new table without row rules fails the build. Proof: test.
- [~] 153. [docs] Guide: "Running Inbox for many client accounts" (agencies and IT providers). Proof: file.
- [~] 154. [docs] A plain statement of what Inbox does and does not do for privacy laws, with no claim of certification. Proof: file.
- [~] 155. [use case] Enterprise angle: a regulated team that needs every send approved and logged. Proof: `docs/use-cases/regulated.md`.
- [~] 156. [blog] Draft: "The wall between accounts, and the test that keeps it up". Proof: draft.

## September 2027: Platform (157 to 172)

- [~] 157. [code] Public API for conversations, messages, customers and articles, with keys per account. Proof: tests generated from the API description.
- [~] 158. [docs] API description file (OpenAPI) and reference pages. Proof: file validates.
- [~] 159. [code] Incoming webhooks: create a conversation from any system. Proof: test.
- [~] 160. [research] Study of an optional auto-send mode for chosen low-risk topics: risks, limits, what the test would be. Ships OFF; the owner decides. Proof: `docs/decisions/auto-send.md`.
- [~] 161. [code] Chat script options: colours, position, greeting, languages, and a script-free link. Proof: manual walk.
- [~] 162. [code] Identify a signed-in visitor to the chat safely (signed token). Proof: test that a forged token is refused.
- [~] 163. [code] Importer: a made-up export in the Zendesk shape. Proof: test.
- [~] 164. [code] Importer: a made-up export in the Intercom shape. Proof: test.
- [~] 165. [code] Importer: a made-up export in the Chatwoot shape. Proof: test.
- [~] 166. [code] Importer: mailbox file (mbox). Proof: test.
- [~] 167. [code] A small client library for JavaScript. Proof: its own tests.
- [~] 168. [code] A tool server so other AI apps can read and draft in Inbox, with sending still held for a yes. Proof: test.
- [~] 169. [docs] Guide: "Build your own product on Inbox". Proof: file.
- [~] 170. [example] Example: a custom channel in under 100 lines. Proof: `examples/custom-channel/` with a test.
- [~] 171. [use case] Builder angle: an agency selling a support desk to its clients. Proof: `docs/use-cases/agency.md`.
- [~] 172. [blog] Draft: "Moving off a paid desk: what comes with you". Proof: draft.

## October 2027: Self-hosting and scale (173 to 186)

- [ ] 173. [code] Docker file and compose file with a real Postgres server. Proof: run on a machine with Docker, recorded.
- [~] 174. [code] Background job queue in Postgres for sends, imports and timers. Proof: test that a crash mid-job does not double send.
- [~] 175. [code] Database migrations that build a new database and upgrade an old one. Proof: test both.
- [~] 176. [code] Backup and restore scripts. Proof: a restore test.
- [~] 177. [test] Load test with made-up traffic; the measured numbers are written down as measured. Proof: `docs/perf/`.
- [~] 178. [code] Health and metrics addresses, and structured logs with no personal data. Proof: test.
- [~] 179. [code] Screen text in more than one language, and answers in the customer's language. Proof: test with two languages.
- [~] 180. [test] Accessibility walk of every screen against a published check list. Proof: `docs/accessibility.md` with findings.
- [~] 181. [code] Phone-sized layout for the inbox. Proof: manual walk at a narrow width.
- [~] 182. [code] Upgrade guide and a version check. Proof: file and test.
- [~] 183. [docs] Guide: "Self-hosting Inbox" for three common hosts. Proof: file.
- [~] 184. [example] Example: one-click deploy file for one host. Proof: file validates; run recorded if a host is available.
- [~] 185. [use case] Enterprise angle: running on your own servers with a local model. Proof: `docs/use-cases/own-servers.md`.
- [~] 186. [blog] Draft: "What we measured, and what we did not". Proof: draft.

## November 2027: Release 1.0 (187 to 200)

- [~] 187. [docs] Full documentation site source: start, guides, reference. Proof: builds locally.
- [~] 188. [example] Three complete example desks (shop, software, service business) with seed data and tests. Proof: `examples/`.
- [~] 189. [docs] "What you can build on Inbox": ten concrete products. Proof: file.
- [~] 190. [test] Every task above is ticked or moved to `KNOWN_ISSUES.md` with a reason. Proof: script that checks the two files.
- [ ] 191. [test] Full manual test walked from a clean clone on a second machine. Proof: recorded result.
- [~] 192. [test] Secret scan, name scan and licence check of every package. Proof: all pass; no copyleft package.
- [~] 193. [docs] Comparison page against other desks, sourced, with "unknown" where unchecked. Proof: file.
- [~] 194. [docs] `CHANGELOG.md` and a release note. Proof: files.
- [~] 195. [code] Sample data reset and a guided first-run screen. Proof: manual walk.
- [ ] 196. [docs] A named maintainer, a support promise and how to report a problem. Proof: files.
- [~] 197. [use case] Consumer angle: a community group answering member questions. Proof: `docs/use-cases/community.md`.
- [~] 198. [blog] Draft: "Inbox 1.0: an open desk where a person always says yes". Proof: draft.
- [~] 199. [blog] Draft: "A year of building in the open: what worked and what did not". Proof: draft.
- [~] 200. [docs] Release candidate handed to the owner with a one-page summary; publishing waits for the owner's yes. Proof: the summary and a tag on the private repo.
