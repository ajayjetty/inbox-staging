# A day on the desk

A walk through a working day with Inbox, using the made-up shop from the demo (`npm run demo`). Every name here is invented.

![The desk: the list on the left, a ticket on the right with an internal note and a draft waiting](img/desk.jpg)

## 1. Morning: read the queue

The list on the left is every conversation, newest first, from website chat, email and text. Each line tells you the channel, the state, who has it, and three things worth acting on:

- **Draft waiting**: the AI has written a reply and it is waiting for your yes.
- **Needs a person**: the website chat could not answer from your articles, or the visitor asked for a person.
- A blue dot: a customer message nobody has opened yet.

Use the filters to narrow it: **Mine**, **Unassigned**, a status, a tag, or search by any word, name, email or phone.

## 2. Answer with a draft

Open a ticket with a draft. Above the draft you see where it came from: "From the article: Returns". If it says "No article covered this", the draft is only a polite holding reply, so write the real answer yourself.

Read the draft. Change any words you like. Press **Send this reply** (or Ctrl+Enter). That press is your yes; nothing is sent before it. The ticket moves to "Waiting on customer".

If the same reply fits many tickets, use **Insert a saved reply**. The customer's first name and the ticket number are filled in for you. A field with no value stays visible as `{{first_name}}` so you can fix it before sending.

## 3. Work the ticket

The bar above the thread:

| Control | What it does |
|---|---|
| Status | Open, Waiting on us, Waiting on customer, Solved, Closed. A closed ticket can only be reopened. When a customer writes again, the ticket comes back to "Waiting on us" by itself |
| Assigned to | Give the ticket to yourself or a colleague |
| Priority | Low, Normal, High, Urgent. High and Urgent show in the list |
| Tags | Type a tag and press Enter. Click the cross to remove it |
| Snooze | Hide the ticket until later. It comes back when the time passes, or at once if the customer writes |
| Summarise | A short summary of a long thread, written by the AI, for the team only |
| Merge into | Move this ticket's messages, notes and tags into another ticket. You can undo it |
| Junk | Out of the list, no drafts, no alerts. Nothing is deleted |
| Add internal note | A note for the team. It is stored apart from messages and cannot be sent |

## 4. When two of you are in the same ticket

If a colleague has the same ticket open, a line says so. If you both press Send in answer to the same customer message, only the first reply goes. The second person sees who replied and can read it, then choose **Send anyway** if their reply is still needed.

## 5. The website chat

The chat answers visitors from your live articles and says "I do not know" when they do not cover the question. Those chats arrive tagged **Needs a person**. Reply from the ticket and your words appear in the visitor's chat window. Press **Take over from the AI** to keep the AI quiet in that chat until you hand it back.

When the chat could not answer, that is a gap in your articles. Open **Knowledge**, write the article, and the next visitor gets an answer.

## 6. One person, every conversation

Click a customer's name to open their page: every ticket with them across channels, and whether they have asked not to be contacted. If the same person shows up twice (once by email, once by phone), merge the two. A merge never loses an opt-out, and you can undo it.

![The customer page](img/customer.jpg)

## 7. People who ask you to stop

A text that says STOP, or a plain request like "please stop texting me", is honoured at once. The ticket shows it, and a reply on that channel is refused even if you press Send.

## 8. End of day: check what went out

**Sent** lists every message that left. **Audit trail** lists every step: message in, draft made, yes given, sent, refused, opted out, with who and when.

## Keyboard

Press `?` on the desk for the list. `j` and `k` move through the queue, `r` writes a reply, Ctrl+Enter sends, `e` solves, `a` assigns to you, `n` adds a note, `t` adds a tag, `/` searches, `g` then `c`, `u`, `k`, `s` or `a` changes tab.
