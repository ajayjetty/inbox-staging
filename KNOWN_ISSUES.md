# Known issues

Honest list of what does not work, is not proven, or is missing. When a task list is finished, the next list is written from this file.

## Not proven

1. **A real model has never been run.** The model call is tested against a fake server only. The request shape, the model name default (`INBOX_MODEL`) and the quality of real answers are unchecked.
2. **A real mail or text carrier has never been used.** Email sending through a connected mailbox is tested against a local test mail server with no encryption. The mail-service and text carriers in `src/server/carriers.ts` are untested code. Real sending is off by default for that reason.
3. **No real mail provider has been connected.** Reading a mailbox (IMAP) is tested against a local test server only. Providers that allow sign-in only through their own consent screen (OAuth) are not supported. There are no ready-made adapters for particular mail services' inbound webhooks; the forwarding format is our own (`examples/forwarding/`).
4. **The text signature check follows the carrier's published scheme but was only tested against our own implementation of it,** not against a real request from the carrier.
5. **Not hand-tested by the owner.** The build session walked part of `MANUAL_TEST.md` in a browser (listed there). The rest is covered by automated tests only.
6. **Only tried on one laptop** (macOS, Node 22). Not tried on Linux, Windows or Node 20.
7. **Answer quality is measured only on a small set we wrote ourselves:** 40 questions about the demo shop. Measured on 2026-11-21 with word search and the stand-in model: 31 right, 0 wrong answers, 9 answerable questions handed to a person because they were worded differently from the article. It has not been run with a real model or with meaning search.

## Limits of what exists

8. **Search is by words only,** done in Postgres with English stemming. A question phrased with different words from the article ("refund" is found, "money back" is not) will get "I do not know". Meaning search exists but is off unless an embeddings server is set, has only been run against a fake server, compares vectors in the Node process (fine for hundreds of passages, not for very many), and its threshold (`EMBEDDINGS_MIN`) is a guess that depends on the model. English only.
9. **The stand-in model repeats a passage word for word.** It is for demos and tests, not for real use.
10. **With a real model, each sentence of an answer is checked against the passages by shared word stems and by numbers.** That catches added claims and invented numbers. It does not catch a sentence that reuses the article's words to say the opposite ("cannot" turned into "can"). The check has only been run against a fake model server.
11. **Website chat answers without a per-message yes** in the default mode, using only published articles. The Setup tab can switch it so every chat answer waits for a person. The rules form, the gap list, the review list and the "this answer was wrong" button were not walked by hand.
12. **Opt-out and opt-in detection is a short list of English patterns** (60 test messages). It will miss some requests. A person can mark a customer as opted out by hand; nobody on the team can opt one back in.
13. **Texting limits.** The rules followed are the United States ones only. Carrier registration is not handled. A customer's time zone is not worked out from their number: quiet hours use the account's zone unless the zone is set on the customer, and there is no screen to set it. The stop confirmation is off unless a person approves its words. Pictures a customer sends are linked at the carrier, not stored, and opening one may need the carrier's own sign-in. A text conversation can only start with the customer texting first.
14. **Send-once is keyed on the words and the customer message being answered.** The same words cannot be sent twice in answer to the same message. If a carrier gives no answer, the message is held and must be reworded to send again.
15. **Email limits.** Threading uses mail headers, then sender and subject; two people writing separately with the same subject get two tickets, and one person writing about two things under one subject gets one. Quote and signature trimming is a list of English, German and French patterns and will miss others. Cleaned HTML keeps structure and links only: no pictures, no colours. Attachments are stored in the database (10 files of 10 MB each per mail; the request limit for forwarded mail is 4 MB in total). Bounce reports are read by pattern and some formats will be missed. A reply always goes to the customer's address on the ticket: there is no bcc, and no way to add a copy the customer did not include. The acknowledgement is one fixed text per account. The timers that fetch mail and send scheduled replies are not themselves tested (their logic is).
16. **Phone numbers** are read with a library by country. A number typed without a country code is read in `INBOX_DEFAULT_COUNTRY` for the whole install, not per account.
16a. **The WhatsApp plug-in is unproven.** It was written from the provider's published request shapes and tested against a fake provider. Message kinds other than plain text are filed as a line that says so. Its 24 hour reply rule and anything about templates should be checked against the provider's current policy.
16b. **When two passages match a question equally, the first one wins** and the answerer does not say that two articles matched. Found while building `examples/text-desk/`.
17. **Database runs inside the Node process (PGlite).** One process, one connection. Fine for a demo and a low-traffic desk; not load tested. A real Postgres server option is not built (task 173). `npm run demo` keeps data in memory and loses it on stop; set `INBOX_DATA_DIR` to keep it.
18. **Rate limits are kept in memory** and reset on restart. They do not work across more than one process. Behind a proxy every caller looks like one address, because proxy headers are not trusted.
19. **Staff alerts are rows shown in the inbox.** No push, no email to staff, and the inbox screen has no alert bell yet; unread dots and tags carry it.
20. **The inbox screen polls every five seconds** and redraws the list. Keyboard shortcuts were walked in one browser only. An open thread does not refresh by itself when a new message arrives; click it again.
21. **Stopping the demo:** use Ctrl+C. Killing only the printed process id can leave the `tsx` launcher running.

## Missing against other desks (see the gap list in `docs/STATE-OF-THE-ART.md`)

22. The January desk is built (tasks 25 to 42). Gaps left in it: the due date has no control on the screen (API only); there is no screen to write a saved reply (API only; two come with the demo); merging asks for a ticket or customer number in a browser pop-up; search is a plain substring match and will be slow on a large desk; "who else is looking" is kept in memory and is a hint only; the stand-in summary only quotes first sentences.
23. Every person on an account can do everything; there are no roles. People are made by the demo seed only. March features have these gaps: routing has no conditions on time of day, language or custom fields; there is a first reply target but none for later replies; "sounds upset" and "asks for a person" are short lists of English phrases; with no model the suggestions come from plain signs only; the once-a-minute timer that raises warnings and escalations is not itself tested (its logic is); the Setup forms take one opening interval per day (the API takes more); alerts for targets have no bell on the screen, only tags in the list.
24. The public help page is one plain page with no branding and no page per article. Article import reads text PDFs only (not scans), one web page at a time (no crawling), and follows no redirects. The import and history controls on the Knowledge tab were not walked by hand.
25. **Actions and forms.** There are no connectors to named shop, billing or order systems: a builder puts three small addresses in front of their own (`docs/actions.md`). A custom action can only be added through the API; there is no form for it on the Setup tab. On a ticket, choosing an action and typing its inputs uses browser pop-ups. Webhook calls are not retried. A change of contact details that would give two customers the same email is refused by the database with a plain failure, not a helpful message. **Word forms are not supported:** they were to come from the sibling FormFill project, which is not published. PDF forms need real form fields; a value is drawn in a basic font, so letters outside it (for example Polish or Greek letters, emoji) are listed as not written. Form filling was proven on a form built for the tests, not on real-world forms.
26. **Reports and analysis.** "Confirmed" relies on a short list of English thank-you phrases and on ratings. Times are clock minutes, not business minutes. Topics are grouped by shared words only. The reports read every ticket in the period into memory, which is fine for thousands and untested beyond. There is no saved report, no schedule and no chart over time beyond tickets per week. The four analyses are Python scripts for an analyst, not part of the product; they need a few hundred megabytes of libraries, were run on Python 3.9 on one laptop, and have only ever seen made-up data. Analyses 2 to 4 need facts the desk does not hold (who left, which plan, who was shown a change). Model cost depends on the vendor reporting token counts in its reply.
27. No single sign-on, two-step sign-in, retention rules, export or delete-a-person (August).
28. No public API, webhooks or importers (September).
29. No Docker file. No more than English (October).
30. No account sign-up screen: accounts and people are made by the demo seed only.

## For the owner

31. **Real-name sweep.** `npm run scan` checks for secrets, real-looking addresses and phone numbers. It cannot know which names are real people. Put your own word list in `.scan-words` and run it before any release.
32. **The name "Inbox" is a working name.**
33. **No maintainer or security contact is named** in `SECURITY.md` yet.
34. **Publishing is your yes.** Only the private backup exists.
35. The planning note on file says the inbox is a module inside the CRM product and that only the owner names open-source projects. This repo was started on the order relayed to the build session. If that order was not yours, say so.

## Privacy tools (August)

36. **The audit chain cannot see rows cut off the end of the trail.** It finds a changed, removed or blanked row in the middle. To catch a shortened trail, keep the `head` value from an export somewhere else and compare. Someone with full database access and the code could also rebuild the whole chain; the check is against quiet edits, not against an owner of the machine.
37. **Hiding of personal data is narrow on purpose.** It removes card numbers (by the card check digit), international bank account numbers, United States social security numbers and card security codes written next to the word for them. It does not remove names, street addresses, dates of birth, ID numbers of other countries, or anything inside an attached file or a picture. It will miss a card number split across two messages.
38. **Deleting a person** removes their conversations, messages, notes, files, agreement records and waiting mail, and blanks the audit rows about those conversations. It does not reach backups, copies already sent to a webhook or an outside system, a mailbox on the mail provider, or the model provider's own logs. Model call counts stay, with no link to the conversation.
39. **Retention** runs once a day while the server is up, 500 conversations per account per run, and only counts time since the last message on a solved or closed conversation.
40. **A data folder made by an older version does not gain new columns.** The schema is created only when missing. Start from a fresh data folder until upgrades are built (October tasks).
41. **Many accounts on one install.** Accounts are made with a command while the server is stopped. There is no screen for a provider to list or create accounts, no per-account model or carrier keys, no per-account backup, no way to move an account to another install, and no invoices for usage. One email address belongs to one account.
42. **For regulated teams, not built:** a hold that keeps a conversation past its retention time, an archive step before deletion, a second approver for chosen subjects, and field-level hiding inside a conversation.
43. **A forgotten password** can only be reset by an owner adding the person again or by whoever runs the server. There is no "forgot my password" email, because the desk sends nothing without a yes and has no mail of its own.

## Platform (September)

44. **The public API is small on purpose.** It cannot send, change a ticket's status, assign, tag, delete anything, or read internal notes, files or the audit trail. A list of articles is not paged. A key that may write can change live articles (see finding F20 in `docs/security/review.md`). Keys have two permissions only, and no end date.
45. **The test tools have published advisories** about their own development server (the test runner and what it is built on). They are not part of a running install. The fix is a major upgrade of the test runner, not yet done.
