# What you can build on Inbox: ten products

Ten concrete things a builder could ship on this code, each with what is already there, what you would add, and what is not proven. None of these exists as a product. The licence (MIT) lets you rename and sell what you build.

For how to build on it without touching the core, read `docs/build-on-inbox.md` first.

| # | The product | Who buys it | Already there | You add | Not there yet |
|---|---|---|---|---|---|
| 1 | **A support desk for one trade** (bike shops, dentists, letting agents) | A business in that trade | Example desks to copy (`examples/desks`), setup files, the chat, email, drafts with a yes | The trade's articles, routing and saved replies as one setup file; your name on it | A provider screen for accounts; hosted billing |
| 2 | **A white-label desk an agency resells** | The agency's clients | One account per client behind a wall, roles, per-account model counts (`docs/many-accounts.md`, `docs/use-cases/agency.md`) | Your theme, your onboarding, a monthly report from the API | Per-client model keys, per-client backups |
| 3 | **A returns desk for online shops** | Shops with many returns | Actions held for a yes, the connector, a returns form filled from the ticket (`examples/returns`, `docs/actions.md`) | The connector to the shop's own order system | Connectors to named shop platforms |
| 4 | **A warranty claims desk** | Makers and repairers | Form filling with no model call, custom fields, files on a ticket (`docs/use-cases/warranty.md`) | Your claim forms, mapped once; your rules for what needs a person | Reading photos or receipts |
| 5 | **A regulated-reply desk** | Lenders, insurers, utilities, public offices | Every send approved and logged, a hash-chained audit trail, retention, export and deletion of a person, single sign-on (`docs/use-cases/regulated.md`) | Your approved wording as articles; your retention time | Legal hold, a second approver, an archive step |
| 6 | **A private desk with a local model** | Teams that may not send data out | Any "chat completions" server as the model, a real Postgres server, no outside call needed (`docs/use-cases/own-servers.md`) | The model server and the hardware | Any test against a real local model |
| 7 | **A booking and enquiries desk for service businesses by text** | Plumbers, clinics, salons | Texting with consent records, stop handling, quiet hours (`examples/text-desk`, `docs/texting.md`) | A carrier account; a link to your calendar as an action | Carrier registration; a calendar connector |
| 8 | **A channel add-on** (a marketplace inbox, a regional messaging app) | Anyone already running Inbox | The channel plug-in shape: one file, about 70 lines, with opt-outs and send-once for free (`examples/custom-channel`) | The four functions for that service | A plug-in point for anything but channels |
| 9 | **A migration service: "we move you off your paid desk"** | Teams leaving another desk | Importers for three export shapes and mailbox files, with a look-first step (`docs/importing.md`) | The work of running it on real exports and fixing what differs | Any run on a real export; attached files; opt-outs |
| 10 | **A support-quality product** (why did customers write, did the answer hold) | Support leads | Honest resolution counts, repeat contacts, an event export, four analysis notebooks, review by sample (`docs/reading-support-data.md`) | Your own analysis on the event export; a dashboard | Any run on real support data |

## What every one of them inherits

Nothing goes to a customer without a person's yes. The same message cannot go twice. An opt-out is respected. One account cannot see another's data. Everything is written down. These sit below every way of building on Inbox and cannot be switched off from outside (`docs/build-on-inbox.md`).

## What every one of them still owes its customers

An honest reading of `KNOWN_ISSUES.md` and `STATUS.md`: it has not been proven with a real model, a real mail provider, a real carrier or a real sign-in system; it has had no independent security review; and nobody has run it for a real team. The first builder to do each of those will find things. That work is the product.
