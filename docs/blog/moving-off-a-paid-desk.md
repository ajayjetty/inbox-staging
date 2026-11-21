# Moving off a paid desk: what comes with you

*Draft. Not published.*

People stay with a support desk they have outgrown for one reason more than any other: the history is in there. Years of conversations, the internal notes that explain why a customer got the answer they got, the tags someone carefully kept. Leaving feels like burning the filing cabinet.

So before asking whether a new desk is better, ask a plainer question: if I left, what would come with me?

We built importers for Inbox this month. This post is an honest list of what they carry, what they leave behind, and what we have not proven.

## What comes

From a Zendesk, Intercom or Chatwoot shaped export, or a plain mailbox file:

- **Every ticket, with its real dates.** A conversation from March 2025 is filed in March 2025, not on the day you imported it. Reports over that period show the old work.
- **Who said what.** Customer messages as the customer's, staff replies as the team's, with the name of the person who wrote them.
- **Internal notes, as internal notes.** A private comment in the old desk stays private in the new one. It is never shown to the customer and can never be sent.
- **Tags and statuses.** Mapped to the nearest thing: "pending" becomes "waiting on customer", "resolved" becomes "solved".
- **Customers.** One record per email address or phone number. Their old tickets and their next message sit on one page.

## What does not come

- **Attached files.** The importer says how many it skipped.
- **Who a ticket was assigned to, ratings, custom fields.**
- **Macros, automations and triggers.** Those are the old desk's logic, not your data. You will rebuild the few you used.
- **Help-centre articles.** They come in a different way: point the knowledge import at each page's address.
- **Opt-outs.** This is the one to stop on. If someone told your old desk "do not email me", that fact is not in a ticket export. Move that list by hand before you write to anyone. We say this at the top of the guide and again here because it is the mistake that hurts a real person.

## What an import must never do

A careless import is dangerous in a way a careless export is not. The old tickets contain thousands of customer messages. A new desk that treats each as "a customer just wrote in" would draft replies to all of them, alert every member of staff, start every reply-time clock, and possibly send an acknowledgement email to everyone who ever contacted you.

So the rule we built to, and tested: importing is filing, nothing else. It sends nothing. It drafts nothing. It raises no alert and calls no webhook. An open ticket from the old desk does not arrive already "late" by the months it sat there. And running the same file twice files nothing the second time, because someone always runs it twice.

There is a "look first" button that reads the file, says what it found and what it could not use, and writes nothing. Use it.

## What we have not proven

The readers follow each product's published object shapes, and the tests run on made-up files we wrote in those shapes. We have not run them on an export from a real account of any of those products. A real file will have a field we did not expect. The first person to try it on real data should expect to adjust a few lines, and should try it on a copy.

We would rather say that than have you find out on moving day.

## The plainer question, again

Whatever desk you use, ask it today: can I get everything out, in a file I can read, without asking permission? If the answer is no, you do not have a desk. You have a landlord.

Inbox's own answer: the data is in a Postgres database on your machine. The public API reads every conversation, message, customer and article. One person's data exports as one file. And the licence lets you take the code too.
