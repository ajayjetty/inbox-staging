# Manual test

About ten minutes. Nothing here sends a real email or text.

Start: `npm install`, then `npm run demo`. Open http://localhost:4100. The terminal prints the sign-in details. Stop with Ctrl+C.

The demo shop has website chat auto-answers turned on so steps 8 to 11 can show them. A new account starts with them off, and every chat answer waits for a person. The demo reads messages with a stand-in word list, not a model, so step 13 shows the flow and says nothing about how well a real model reads.

| # | Do this | You should see |
|---|---|---|
| 1 | Sign in as the first demo person | A list of six conversations: two website chats, two emails, two texts. The top right says "Catcher: nothing leaves this machine" |
| 2 | Open the email from Priya Raman | Her message, and below it a draft "written by the AI" with the tag "From the article: Returns" |
| 3 | Press **Send this reply** | A green line "Sent by the local catcher". The reply appears in the thread as "Team" |
| 4 | Open the **Sent** tab | The email to priya.raman@example.com with the subject "Re: Return a helmet" |
| 5 | Open the email from Lena Fischer, change the draft's words, press Send | The changed words are what appears in the thread and in Sent |
| 6 | Open the text from +12025550143, press **Discard draft** | The draft is gone. Nothing new in Sent |
| 7 | Open the text from +12025550177 (it says STOP), type a reply, press Send | An orange line: this person has asked not to be contacted. Nothing new in Sent |
| 8 | Open http://localhost:4100/demo-site.html in a second tab, open the chat, ask "Can I return a helmet?" | An answer taken from the Returns article. The article says "item", not "helmet": the demo shop's own word list (Knowledge, "Your own words") says they mean the same. Remove that line from the list and ask again: it says it does not know |
| 9 | In the same chat ask "Do you rent kayaks?" | "I do not know that yet, and I will not guess. A person on the team will reply here." |
| 10 | Back in the inbox, open that website chat (tagged "Needs a person"), type a reply, press Send | Within a few seconds the reply appears in the chat on the demo site |
| 11 | In the inbox press **Take over from the AI** on that chat, then ask the chat "What are your opening hours?" | No AI answer arrives. Press "Hand back to the AI", ask again, and the AI answers |
| 12 | In a terminal: `node scripts/simulate.mjs email` | `200`, and a new email conversation with a draft appears in the inbox |
| 13 | `node scripts/simulate.mjs text "please stop texting me"` | `200`. The conversation shows "This person asked not to be texted" and has no draft |
| 14 | `INBOX_SECRET=wrong node scripts/simulate.mjs email` | `403` with "bad signature, or the post is more than five minutes old". Nothing new in the inbox |
| 15 | Open the **Knowledge** tab, add an article "Kayaks" with the body "We do not rent kayaks.", then ask the chat about kayaks again | The chat now answers from the new article |
| 16 | Open the **Audit trail** tab | Every step above, newest first: message in, draft made, yes given, sent, send refused, opted out, taken over |
| 17 | Sign out. Sign in as the second demo person | One conversation only (Noor Haddad). None of the first shop's conversations, articles, sent mail or audit rows |

## Tickets (added with the January tasks)

| # | Do this | You should see |
|---|---|---|
| 18 | Open any conversation. Change the first dropdown to "Solved" | The list line under the customer's name says "Solved" |
| 19 | Change the second dropdown to "Leo", then choose "Mine" in the list filter | The ticket leaves your list. Choose "All" and it is back, marked "Leo" |
| 20 | Type a tag in "Add a tag" and press Enter | The tag appears on the ticket and in the list line. The small cross removes it |
| 21 | Press **Add internal note**, type something, confirm | A dashed note in the thread that says it is never sent to the customer |
| 22 | Choose "Insert a saved reply" above the reply box | The reply box fills with the customer's first name and the ticket number. Nothing is sent until you press Send |
| 23 | Type "helmet" in the search box | Only the conversation that mentions a helmet stays in the list |

| 24 | With no mouse: press `j` twice, `a`, `t`, type a tag, Enter, Esc | The third ticket is open, assigned to you, with the tag |
| 25 | Press `r`, then Ctrl+Enter on a ticket with a draft | The draft is sent to the catcher |
| 26 | Press `n`, type a note, Ctrl+Enter | A dashed note appears in the thread |
| 27 | Press `e`, then `/`, type a word, Esc, then `g` `u`, then `?` | The ticket is solved; the list is searched; the Customers tab opens; the shortcut list shows |
| 28 | Click a customer's name on a ticket | Their page: every ticket with them, and any opt-out |
| 29 | On a ticket choose Snooze, "For one hour" | It leaves the list. Choose "Snoozed" in the first filter and it is there |
| 30 | Press **Summarise** on a ticket | A summary box above the thread, marked as written by the AI and never sent |
| 31 | Press **Junk** on a ticket | It leaves the list. Choose "Junk" in the first filter and it is there, with a "Not junk" button |
| 32 | Sign in as the second person on the first account in another browser, open the same ticket | Each of you sees a line that the other is looking at it |

## Routing, hours and hand-off (added with the March tasks)

| # | Do this | You should see |
|---|---|---|
| 33 | Setup tab, Teams: name a team "Workshop", choose "In turn", tick both people, Add team | "Workshop: Maya, Leo (in turn)" |
| 34 | Setup tab, Routing rules: name a rule, words "service, puncture, repair", send to Workshop, tag "workshop", Add rule | The rule in words: when says service or puncture or repair, then team Workshop, tag workshop |
| 35 | `node scripts/simulate.mjs email "I need a repair for my puncture. This is ridiculous."` | A new ticket in team Workshop, given to a person, tagged workshop, with a suggestion "priority high" and an Accept button |
| 36 | On that ticket open "Why it landed here" | The rule's name, the word that matched, and what it did |
| 37 | Setup tab, Hours and targets: set a first reply target of 60 and Monday 09:00 to 17:00, Save | "Saved", and tickets show "First reply: on time, due ..." |
| 38 | On the demo site chat write "This is ridiculous" | An apology and a promise of a person, with the next opening time if you are closed. No article |
| 39 | Open that chat in the inbox | A box "Handed to a person" with the reason, a summary and what was asked |

## Email (added with the April tasks)

| # | Do this | You should see |
|---|---|---|
| 40 | With the demo running: `INBOX_SECRET=demo-only-secret-not-for-real-use INBOX_ADDRESS=harbor-bikes.1.229610de66@in.example.com node examples/forwarding/forward.mjs examples/forwarding/sample.eml` | `200`, and a ticket from Ana Reis with Rui Reis copied, her signature set aside, and a draft from the Warranty article |
| 41 | On an email ticket with formatting, press "Show with formatting" | The mail with bold and links in a framed box. No pictures load |
| 42 | On a ticket whose customer copied someone, look under the reply box | A ticked box per copied address, an Attach control and a "Send at" time |
| 43 | Setup, Hours and targets: set "Seconds to undo" to 20, Save. Send a reply | "It will be sent ... Nothing has left yet" with an **Undo send** button. Press it: the reply is a draft again and Sent is unchanged |
| 44 | Setup, Your signature: write one, Save. Send an email reply | The signature is at the end of the mail in Sent |
| 45 | Setup, Acknowledgement: write a text, leave the approval unticked, Save. Simulate a new email | Nothing in Sent. Tick the approval, Save, simulate another new email: the acknowledgement is in Sent, once |

## Text and messaging (added with the May tasks)

| # | Do this | You should see |
|---|---|---|
| 46 | Open a text ticket and type in the reply box | A count under the box: characters and parts. Paste an emoji: the count says it makes each part shorter |
| 47 | Setup, Texting rules: set quiet hours that include the present time, Save. Send a text reply | "It is quiet hours for this customer until ..." and the "Send at" box filled in with that time |
| 48 | `node scripts/simulate.mjs text "please stop texting me"`, then `node scripts/simulate.mjs text "START"` | After the first: "asked not to be texted", and the number is under "Asked not to be contacted" on the Customers tab. After the second: "asked to be contacted again", and it has left that list |
| 49 | Open a customer who texted | "Agreed to be contacted: Text ...: They wrote to us first on this channel", with their words and the time |
| 50 | On that customer press **Mark as opted out** and give a reason | A reply to them is refused. There is no button to undo it |
| 51 | Setup, Text and messaging channels | A row for Text and a row for WhatsApp, each with the address to give the provider |

## Actions and forms (added with the June tasks)

Follow `examples/returns/README.md`: it starts a made-up order system, loads the example and walks one return from the first email to the refund. In short:

| # | Do this | You should see |
|---|---|---|
| 52 | Simulate an email that names order 5512 | A box on the ticket: "Suggested: Look up order 5512..." with **Approve and run** |
| 53 | Approve it | The order's status, total, date and items, in the box |
| 54 | Press **Fill a form**, type the three values asked for | A new draft with the form attached, and a line saying what was filled from where and what was left blank and why |
| 55 | Send the draft, then open the Sent tab | The reply, with the form listed as attached |
| 56 | Press **Action**, choose the refund, give the order, a sum and a reason; approve it; approve it again | Done once. The second time: already done. The order system's terminal shows one refund |
| 57 | Propose a refund over the limit | Refused before it is proposed, with the limit named |

## Reports (added with the July tasks)

| # | Do this | You should see |
|---|---|---|
| 58 | Reply to and solve two or three email tickets, then open the **Reports** tab | Tiles: tickets, confirmed, went quiet, came back, still open, and "answered by the AI alone, then silence" |
| 59 | Look at the top right of each chart | One of three labels: Counts; Moves together, not proven cause; Tested for cause, see notes |
| 60 | Press "Download the event log (CSV)" | A file with the columns ticket_id, customer_id, channel, team_id, event, at, value, and no names, emails or message text |
| 61 | Press "Pick 10 answers to review", mark one Right and one Wrong | "Week of ...: 1 of 2 right". The wrong one is on the Knowledge tab under "Answers marked as wrong" |
| 62 | Optional, needs Python: follow `analytics/README.md` | "10 of 10 planted effects recovered" |

## People, sign-in and privacy (August)

| # | Do this | You should see |
|---|---|---|
| 63 | Open **People and security**. Add a person with the role Agent, sign out, sign in as them | They see conversations. People, single sign-on, sessions and retention are not on their screen |
| 64 | As the owner: "Set up two-step sign-in", add the key to an authenticator app, type the code | Ten recovery codes, shown once. Sign out and in: the form asks for a code after the password |
| 65 | On **Audit trail**, press "Check the trail has not been changed" | "All N rows follow one another and none was changed", and the value the trail ends in |
| 66 | On **Customers**, open one, press "Download everything held about this person" | One file with their details, conversations, messages, notes and agreement records, and nobody else's |
| 67 | Press "Delete this person", type delete | A receipt with counts. The customer is gone from the list. The audit check still passes and says some rows were blanked by a deletion on record |
| 68 | On **People and security**, set "How long conversations are kept" to 365 days and save | "Saved." Nothing is deleted until a solved or closed conversation is older than that |
| 69 | In the demo site chat, type a made-up card number such as 4242 4242 4242 4242 | In the desk the message reads "[card number removed]" and a note says a card number was removed before storing |
| 70 | Sign in as the second account (`sam@quill.example`) in a private window, next to the first | Different conversations, customers, articles, people and audit trail. Nothing of Harbor Bikes anywhere |
| 71 | On **People and security**, press "Change my password", give the current and a new one | You are asked to sign in again; the old password no longer works |
| 72 | On **People and security**, under API keys, name a key and press "Make a key". Copy it and run the `curl` line from `docs/api/README.md` | The key is shown once. The call lists conversations. After a reload the key is not on the page, only its last four characters |
| 73 | Open `/demo-site.html?color=%230a7d4f&position=left&language=es&greeting=Hola&title=Harbor%20Bikes` and open the chat | A green button in the bottom left, the heading "Harbor Bikes", the greeting as the first line, Spanish labels ("Enviar") |
| 74 | Open `/c/demo-harbor-bikes?lang=fr`, type a question and press Enter | A plain page with French labels; your question and the answer appear after the page reloads. View the page source: there is no script in it |
| 75 | On **People and security**, under "Signed-in visitors on the chat", press "Make the secret" | A secret, shown once. Follow `docs/chat-identity.md` to make a token with it and put it on the chat script tag: that chat shows "Signed in as ..." in the desk |
| 76 | On **Setup**, under "Bring history in from another desk", pick Zendesk, choose `examples/import/zendesk.json`, press "Look first", then "Import" | "This file has 4 tickets, 8 messages and 1 internal note. Nothing was written." Then "Filed ...". The tickets are in the list with their 2027 dates. No draft, no alert, nothing under Sent |
| 77 | Pick **Español** in the menu at the top of the desk | The tabs, filters, statuses and the buttons of a conversation are in Spanish. What customers wrote is unchanged. Pick English to go back |
| 78 | On the demo site chat, write "Hola, ¿puedo alquilar un kayak para el fin de semana con mi familia?" | The chat answers in Spanish that it does not know and a person will reply. In the desk the conversation is tagged "Wrote in Spanish" |
| 79 | Make the browser window as narrow as a phone (about 375 pixels), or open the desk on a phone | The list fills the screen. Tap a conversation: it replaces the list, with a Back button. The tabs are one row you can slide. Nothing scrolls sideways |
| 80 | With the keyboard only: press Tab once on the desk | "Skip to the content" appears. Press Enter: focus moves past the header. Tab into the list and wait ten seconds: your place in the list is kept |
| 81 | Make a new account (`scripts/new-account.mts`), start the server with `npm start`, sign in | "Getting started" with six steps, all "To do", and a menu of three example desks |
| 82 | Pick "An online shop" and press "Load this example" | Four conversations appear. Three are emails; two have "Draft waiting". The one that mentions a chargeback has no draft and is marked for a person |
| 83 | On **Setup**, in "Getting started", press "Remove the 4 example conversations" | The list is empty again. The seven articles and two teams are still there. The audit check still passes |
| 84 | On **Knowledge**, under "Try a question", type "Can I return a kayak?" and press "Try it" | "The chat would say it does not know", and why: the closest article is Returns, but it has nothing for "kayak" |
| 85 | Type "Can I return a helmet?" | The answer from the Returns article, and "with your own word list standing in for helmet". The list is just below, under "Your own words" |

## Before the owner's hand test

Steps 1 to 19 were walked on a fresh demo in Chrome by script at commit `edfb7a4`: 19 of 19, no page errors. This is a readiness check and does not replace the hand test.

## What was walked by the build session (2026-11-21)

In a browser, on the demo: steps 1 to 4, 8, 9, 20, 23 to 27 (keyboard only), the customer page of step 28 (opened from the Customers tab, not from a ticket), steps 33 to 37 (the forms were filled by script in the page, not typed), steps 41 and 42 (on a mail posted by script), and steps 46, 49 and 51 (read from the page by script), and steps 58 and 59 (seen in a screenshot). Step 62 was run in a terminal. In a terminal: steps 12 and 14, a signed text, and a wrongly signed text (403). Steps 5 to 7, 10, 11, 13, 15 to 19, 21, 22, 29 to 32, 38 to 40, 43 to 45, 47, 48, 50, 52 to 57, 60 and 61 are each covered by an automated test but were **not** walked by hand in the browser. The owner has not hand-tested anything yet.

August screens, on the demo in a browser (by script in the page, not typed): signed in, opened People and security (five cards, both people listed), saved a retention time, ran the audit check (passed), started two-step set-up and saw a wrong code refused, deleted the last customer on the list and read the receipt, then ran the audit check again (passed, two rows blanked). Not walked: steps 63, 64 past the wrong code, 66 and 69, and single sign-on against a real sign-in system.

API keys, on the demo in a browser (by script in the page): made a read key, listed conversations with it (two returned, with a next page), saw the same key refused for a write (403), and after reloading saw only its last four characters.

Chat options, on the demo in a browser (typed and clicked): step 73 as written, then asked for the opening hours and got the answer; step 74 as written. Seen on the way: the demo page used to suggest "Can I return a helmet?", which the chat does not answer since the search was made stricter. The page and step 8 now suggest questions it does answer, and say so.

Import screen, on the demo in a browser (by script in the page, with a one-ticket made-up file): looked first, imported, and saw the ticket in the list as Solved with its original date. A stray word ("false") showed under the result and was fixed; the fix was not walked again.

Languages, on the demo in a browser: step 77 as written (tabs, filters, a conversation's buttons and the draft label in Spanish; the customer's English message unchanged; some labels such as Unassigned, Snooze and Attach still English, as the guide says). Step 78 was not walked; it is covered by a test.

Phone layout and accessibility, on the demo in a browser: step 79 at 375 and 320 pixels on all eight screens (measured, no sideways scrolling; every tap target at least 40 pixels at 375); step 80 by script (the skip link is the first focusable thing and moves focus; focus stayed on the same conversation across a list refresh). Contrast was measured in the light and dark themes. No screen reader was used.

First run, in a browser on a brand-new account on a real (not demo) server with a throwaway data folder: steps 81 to 83 as written (by script in the page for the clicks). The data folder was deleted afterwards. The check that the chargeback email has no draft was seen in the test, after the fix, not re-walked.

Knowledge page, on the demo in a browser (by script in the page): steps 84 and 85 as written.
