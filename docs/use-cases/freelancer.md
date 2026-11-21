# Use case: a freelancer with one support address

A consumer-side example. The person is made up.

## The situation

A freelance developer sells a small paid plugin. Support is one address, `help@`, answered between client work. The same ten questions make up most of the mail: how to install, where the licence key is, how to get an invoice, whether it works with the newest version. Some days there are two mails, after a release there are forty. Nobody else is going to answer them, and a wrong answer sent in a hurry costs a refund.

## What they set up, once

1. **Ten articles**, one question each, in their own words. Installing, licence keys, invoices, refunds, supported versions.
2. **The mailbox connected** on the Setup tab (IMAP and SMTP with an app password), so replies come from the real `help@` address. Or the address forwarded with the script in `examples/forwarding/`.
3. **A signature.**
4. **"Never say":** "guarantee", "will be fixed by". **"Always a person":** "chargeback", "lawyer". With one person on the desk everything goes to them anyway; the lists stop the draft from wording a promise.
5. **An undo window of 20 seconds,** because the mistake a tired person makes is pressing Send on the wrong ticket.

## What a morning looks like

Open the inbox. Thirty mails arrived overnight after a release.

| What is in the list | What it takes |
|---|---|
| Eighteen tickets with a draft "From the article: Supported versions" | Read, press Send. A few seconds each |
| Four with a draft from the wrong article, or no article | Write two lines by hand. One of them becomes a new article with "Write an article from this" |
| Three out-of-office replies and a newsletter | Nothing. They were filed with "No draft: automatic mail" |
| Two mails from the same customer about the same order | One ticket: the second mail joined the first by its thread headers |
| One "unsubscribe" | Nothing. The address is opted out and cannot be mailed again by accident |
| One angry mail | It has a suggestion "priority high". The draft is only a starting point; they write this one themselves |
| One bounce report | The customer's address is marked. The freelancer finds the right address in the order system |

The gap list on the Knowledge tab shows that five people asked about something no article covers. That is the eleventh article.

## Why this shape suits one person

- **No send without a press.** Being interrupted mid-morning cannot result in a half-checked answer going out.
- **Send-once.** A double click, or two browser tabs, sends one mail.
- **Undo.** Twenty seconds to take back the wrong one.
- **No bill per answer.** The software is free and the stand-in model costs nothing. With their own model key they pay their model vendor for what they use; we have not measured that cost, so no figure is given here.
- **It runs on a laptop.** One command, no database to install.

## What they give up, today

- No phone app. The inbox is a web page.
- The mailbox connection has not been run against a real mail provider yet, and does not support providers that only allow sign-in through their own consent screen.
- No link to their shop, so the desk does not know who bought what. Refunds and licence lookups are done elsewhere.
- Word search will miss a question phrased in words the articles do not use. Meaning search needs an embeddings server.
- If the laptop is off, nothing is fetched. A small server is needed for mail to be read around the clock.
