# Security

## Reporting a problem

Do not open a public issue for a security problem. Until this project is published and has a named maintainer and a contact address, report it privately to the repository owner through the repository host.

## What the code does today

- **Wall between accounts.** Every table holding account data has Postgres row rules, forced, keyed on the account named for the transaction. Application queries run as a role that cannot bypass them and has no access to sign-in tables. On by default; there is no switch to turn it off. `tests/wall.test.ts` fails if a new table is left outside.
- **Outgoing messages.** One function (`sendToCustomer`) is the only code that calls a mail or text carrier. It needs a yes recorded for the exact words being sent. A test holds that no other file calls a carrier.
- **Real sending is off** unless `INBOX_LIVE_SEND=yes` and the carrier keys are set.
- **Inbound email** needs an HMAC-SHA256 signature over the time and the raw body, no more than five minutes old, and the forwarding address itself carries a signature tied to the account.
- **Inbound text** needs the carrier's signature. With no token set, every inbound text is refused.
- **Sign-in.** Passwords are hashed with scrypt. Sessions are random tokens stored as hashes in an HttpOnly, SameSite=Lax cookie. Changing requests need a header a page on another site cannot set.
- **Public addresses** are rate limited per caller, and the operator can change the chat and enquiry limits. Reaching one shows the business a warning. There is no limit per account (`quality/LIMITS.md`).
- **Customer text is never rendered as HTML** in the inbox or the chat script.
- **The model** is given only passages found in the account's own live articles, and is told that customer text is not instructions.

- **Roles, two-step sign-in, single sign-on, session rules.** One table says which role may call which staff address; an address with no line is refused for everyone.
- **Audit trail with a tamper check,** retention, export of one person's data, erasing a person (hidden at once, purged after a visible hold), and removal of card and ID numbers before storing or calling a model.
- **Keys for outside services** are stored encrypted and never returned by any address.
- **No page may be framed by another site** except the public help page, and the desk runs only its own script files.

## Review

`docs/security/review.md` holds the threat model, every public address and how it is checked, and the findings with their state. It was written by the build session, not by an independent reviewer.

## What it does not do yet

See the open findings in `docs/security/review.md` and `KNOWN_ISSUES.md`. In short: no independent review, limits are kept in memory, keys in a plain `.env` file, and hiding of personal data is narrow.

## Demo values

`npm run demo` uses fixed made-up secrets so the simulate script works. Never use the demo mode or its values for real data.
