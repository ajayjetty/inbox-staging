# Security

## Reporting a problem

Do not open a public issue for a security problem. Until this project is published and has a named maintainer and a contact address, report it privately to the repository owner through the repository host.

## What the code does today

- **Wall between accounts.** Every table holding account data has Postgres row rules, forced, keyed on the account named for the transaction. Application queries run as a role that cannot bypass them and has no access to sign-in tables. On by default; there is no switch to turn it off. `tests/wall.test.ts` fails if a new table is left outside.
- **Outgoing messages.** One function (`sendToCustomer`) is the only code that calls a mail or text carrier. It needs a yes recorded for the exact words being sent. A test holds that no other file calls a carrier.
- **Real sending is off** unless `INBOX_LIVE_SEND=yes` and the carrier keys are set.
- **Inbound email** needs an HMAC-SHA256 signature over the raw body, and the forwarding address itself carries a signature tied to the account.
- **Inbound text** needs the carrier's signature. With no token set, every inbound text is refused.
- **Sign-in.** Passwords are hashed with scrypt. Sessions are random tokens stored as hashes in an HttpOnly, SameSite=Lax cookie. Changing requests need a header a page on another site cannot set.
- **Public addresses** are rate limited per caller and per account per day.
- **Customer text is never rendered as HTML** in the inbox or the chat script.
- **The model** is given only passages found in the account's own live articles, and is told that customer text is not instructions.

## What it does not do yet

See `KNOWN_ISSUES.md`. In short: no roles beyond one owner per account, no single sign-on, no two-step sign-in, rate limits are in memory, keys are read from a plain `.env` file, there is no personal-data redaction before text goes to a model, and there has been no outside security review.

## Demo values

`npm run demo` uses fixed made-up secrets so the simulate script works. Never use the demo mode or its values for real data.
