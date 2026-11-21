# Manual test

About ten minutes. Nothing here sends a real email or text.

Start: `npm install`, then `npm run demo`. Open http://localhost:4100. The terminal prints the sign-in details. Stop with Ctrl+C.

| # | Do this | You should see |
|---|---|---|
| 1 | Sign in as the first demo person | A list of six conversations: two website chats, two emails, two texts. The top right says "Catcher: nothing leaves this machine" |
| 2 | Open the email from Priya Raman | Her message, and below it a draft "written by the AI" with the tag "From the article: Returns" |
| 3 | Press **Send this reply** | A green line "Sent by the local catcher". The reply appears in the thread as "Team" |
| 4 | Open the **Sent** tab | The email to priya.raman@example.com with the subject "Re: Return a helmet" |
| 5 | Open the email from Lena Fischer, change the draft's words, press Send | The changed words are what appears in the thread and in Sent |
| 6 | Open the text from +12025550143, press **Discard draft** | The draft is gone. Nothing new in Sent |
| 7 | Open the text from +12025550177 (it says STOP), type a reply, press Send | An orange line: this person has asked not to be contacted. Nothing new in Sent |
| 8 | Open http://localhost:4100/demo-site.html in a second tab, open the chat, ask "Can I return a helmet?" | An answer taken from the Returns article |
| 9 | In the same chat ask "Do you rent kayaks?" | "I do not know that yet, and I will not guess. A person on the team will reply here." |
| 10 | Back in the inbox, open that website chat (tagged "Needs a person"), type a reply, press Send | Within a few seconds the reply appears in the chat on the demo site |
| 11 | In the inbox press **Take over from the AI** on that chat, then ask the chat "What are your opening hours?" | No AI answer arrives. Press "Hand back to the AI", ask again, and the AI answers |
| 12 | In a terminal: `node scripts/simulate.mjs email` | `200`, and a new email conversation with a draft appears in the inbox |
| 13 | `node scripts/simulate.mjs text "please stop texting me"` | `200`. The conversation shows "This person asked not to be texted" and has no draft |
| 14 | `INBOX_SECRET=wrong node scripts/simulate.mjs email` | `403 bad signature`. Nothing new in the inbox |
| 15 | Open the **Knowledge** tab, add an article "Kayaks" with the body "We do not rent kayaks.", then ask the chat about kayaks again | The chat now answers from the new article |
| 16 | Open the **Audit trail** tab | Every step above, newest first: message in, draft made, yes given, sent, send refused, opted out, taken over |
| 17 | Sign out. Sign in as the second demo person | One conversation only (Noor Haddad). None of the first shop's conversations, articles, sent mail or audit rows |

## What was walked by the build session (2026-11-21)

In a browser, on the demo: steps 1 to 4, 8 and 9. In a terminal: steps 12 and 14, a signed text, and a wrongly signed text (403). Steps 5 to 7, 10, 11, 13 and 15 to 17 are each covered by an automated test but were **not** walked by hand in the browser. The owner has not hand-tested anything yet.
