# Moving in from another desk

Inbox can read history from four kinds of file and file it as old tickets: with their dates, who said what, internal notes, tags and customers.

**Read this first.** The readers were written from each product's published object shapes and tested on made-up files in those shapes (`examples/import/`). They have **not** been run on an export from a real account of any of these products. Expect to find a field or two that needs adjusting on your first real file. Always "look first", and try it on a copy.

## What an import does and does not do

It does:
- make one ticket per ticket or conversation in the file, with its original dates and status;
- file each message as from the customer or from the team, and each private comment as an internal note;
- make or match one customer per email address (or phone number), so a person's history from the old desk and their new messages sit on one customer page;
- turn formatted text into plain text;
- take card numbers and the like out, as for any message;
- write one line in the audit trail per run.

It never:
- sends anything to anyone, makes a draft, raises an alert, calls a webhook, or sends an acknowledgement;
- sets off reply-time warnings for time that passed in the old desk;
- files the same ticket twice: running a file again skips what is already there.

It does not bring: attached files, who a ticket was assigned to, satisfaction ratings, custom fields, macros, automations, help-centre articles, or **opt-outs**. That last one matters: if people asked your old desk not to be contacted, move that list by hand (Customers, "Mark as opted out") before you write to anyone.

## The four sources

| Source | The file | How statuses map | Notes |
|---|---|---|---|
| Zendesk | JSON with `tickets`, `users`, and comments either inside each ticket (`comments`) or in a `comments` list with `ticket_id` | new, open: open. pending: waiting on customer. hold: waiting on us. solved, closed: the same | A comment with `public: false` becomes an internal note. A user whose `role` is not `end-user` is the team |
| Intercom | JSON with `conversations`, each with `source` and `conversation_parts` | open: open. snoozed: waiting on customer. Anything else: closed | Parts of type `comment` are messages and `note` are internal notes. Assignments, closes and the like carry no words and are left out |
| Chatwoot | JSON with `conversations` (or the API's `data.payload`), each with `meta.sender` and `messages` | open: open. pending: waiting on us. snoozed: waiting on customer. resolved: solved | `message_type` 0 is the customer, 1 is the team, `private` is an internal note. Activity lines are left out |
| Mailbox file (mbox) | The standard mailbox format most mail programs can export | All closed | Messages are grouped into threads by their reply headers, then by subject and sender. Tell it which addresses are yours, or every message is filed as from a customer |

How you get these files out of each product is that product's business and changes over time: use its own export or API documentation.

## In the desk

**Setup**, "Bring history in from another desk". Pick the source, choose the file, press **Look first**. It says how many tickets, messages and notes it found and lists anything it could not use. Nothing is written. Then press **Import**. Files up to 7 MB.

## By command, for large files

Stop the server (the built-in database is opened by one process at a time), then:

```bash
INBOX_DATA_DIR=./data npx tsx scripts/import.mts zendesk export.json admin@your-company.example --dry-run
```

```bash
INBOX_DATA_DIR=./data npx tsx scripts/import.mts mbox support.mbox admin@your-company.example --own help@your-company.example,sales@your-company.example
```

The email is an admin or owner of the account the history goes into. Up to 20,000 tickets per file.

## After an import

- Imported tickets carry "Imported from ..." on each message, and can be found, tagged, merged and reopened like any other.
- Reports include them, at their original dates. A report over a period before you moved will show the old desk's work.
- If you set a retention time, old solved and closed tickets are deleted by it like any others. Set it after you have looked at what came in.
- A reply to an imported ticket goes by email (or text) to the customer's address, with your yes, like any reply.
- There is no "undo import" button. To take one back, delete the customers it made (Customers, "Delete this person"), or start from a copy of the data folder.

## Proof

`tests/importers.test.ts`: each source on its made-up file, the same file twice, a dry run, a card number removed, nothing drafted or alerted or sent, no reply-time warnings for imported open tickets, and a new email from an imported customer landing on the same customer.
