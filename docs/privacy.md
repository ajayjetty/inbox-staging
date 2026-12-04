# What Inbox does and does not do for privacy laws

**Inbox is software. It is not certified against anything, it has not been audited by anyone outside, and installing it does not make an organisation compliant with any law.** Whether you meet a law depends on things no desk software can do for you: why you hold the data, what you told people, your contracts with your providers, who has the server password. Ask a lawyer about your duties. This page says, plainly, which tools exist and where they stop.

## Tools that exist

| A duty many privacy laws describe | What Inbox gives you | Where it stops |
|---|---|---|
| Tell a person what you hold about them (for example, the right of access in the EU's GDPR, Article 15) | **Download everything held about this person** on a customer's page: their details, every conversation and message, internal notes, file names, agreement records | It is one JSON file, not a formatted letter. The files themselves are listed, not included. It covers this desk only, not your other systems |
| Delete a person's data on request (GDPR Article 17 is one such rule) | **Erase this person**, in two steps. First they are marked erased and hidden from every screen, address and model call at once, with a receipt. After the account's hold period (30 days unless the account changes it, shown on the screen) the rows are deleted for good by a job that runs hourly. During the hold the erasure can be restored | During the hold the data is still in the database, hidden from the app but readable by whoever runs the server, so count the hold when you answer a request. Backups, copies already sent to a webhook or another system, the mailbox at your mail provider, your model provider's logs. An opt-out is kept as a one-way mark so the request not to be contacted survives. It ends only if that person asks to be contacted again |
| Do not keep data longer than needed (storage limitation) | A per-account time after which solved or closed conversations are deleted | You choose the time; empty means forever. Open conversations are never deleted. Customer records with no conversations left are not removed by it |
| Respect a request not to be contacted | Stop words and plain requests on text, one-click unsubscribe on email, a manual opt-out with a reason; the send door refuses an opted-out address and refuses when the opt-out list cannot be read | Detection is English patterns (`KNOWN_ISSUES.md` item 12). Texting rules followed are the United States ones |
| Keep a record of agreement to be messaged | An agreement record per address and channel: how, the words used, when, and when it ended | You must still ask in a lawful way. The record proves what was captured, not that it was enough |
| Limit who can see data | Roles with one rule table, two-step sign-in, single sign-on, idle time-out, allowed networks, a wall between accounts | No field-level hiding: a person who can open a conversation sees all of it |
| Know who did what | An audit trail of every message in, draft, yes, send, refusal, export and deletion, chained with hashes so a quiet edit is found | Someone with the database and the code can rebuild the chain. Keep the end value of an export elsewhere |
| Keep card data out | Card numbers (by check digit), international bank account numbers, United States social security numbers and card security codes are removed before a message is stored and again before any model call | Narrow on purpose. It does not find names, addresses, dates of birth, health details, ID numbers of other countries, or anything inside a file or picture. **It does not make an install fit to take card payments**, and nothing here has been assessed against the card industry's standard (PCI DSS) |
| Protect keys | Keys for outside services are encrypted at rest and never returned by any address | The encryption key is `INBOX_SECRET` in a plain `.env` file on the same machine |

## Things Inbox does not do at all

- **Encryption of the database at rest.** Messages are stored as plain text in the database file. Use an encrypted disk.
- **Encryption in transit.** The server speaks plain HTTP. Put it behind a proxy that holds a certificate.
- **Choosing where data lives.** It lives where you run it. Your model provider and carriers process message text wherever they do; that is your contract with them, not a setting here.
- **A register of processing, a data protection impact assessment, a breach notice, a cookie banner, a privacy notice.** Those are documents and decisions, not features.
- **Consent for the website chat.** The chat script stores one random key in the visitor's browser so their conversation continues. Whether that needs notice or consent where you operate is your call.
- **Age checks, or special handling of health, financial or children's data.** Nothing in Inbox treats such data differently. It has not been assessed for health-data rules in any country (in the United States, HIPAA), and no agreement that such rules require is offered with it.
- **Stopping staff from typing personal data into notes or articles,** beyond the card and ID number filter above.

## What goes to a model

With a model key set, the model is sent: the customer's message (after the filter above), up to a few earlier messages of the same conversation, and the passages found in your own live articles. For a drafted reply it is also given the customer's name, for the greeting. It is not sent the customer's email address or phone number as such, but a customer may have typed them in a message, and names are not removed. With no key, nothing leaves the machine. What your model provider keeps and for how long is in your agreement with them.

## If you are asked "are you compliant?"

An honest answer has three parts: which law, what your organisation does, and what the tools do. This page is only the third part.
