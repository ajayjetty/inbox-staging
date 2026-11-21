# Example: forwarding a support address into Inbox

`forward.mjs` reads one email and posts it to Inbox, signed. It is the whole of what a forwarder has to do.

## Try it against the demo

Start the demo in one terminal:

```bash
npm run demo
```

In another, forward the sample mail. The demo's secret and address are fixed made-up values printed when it starts (the address is on the "Forwarding" line):

```bash
INBOX_SECRET=demo-only-secret-not-for-real-use INBOX_ADDRESS=harbor-bikes.1.229610de66@in.example.com node examples/forwarding/forward.mjs examples/forwarding/sample.eml
```

It prints `200` and the ticket number. In the inbox there is a new email ticket from Ana Reis, with Rui Reis copied, her signature set aside, and a draft from the Warranty article.

## The format

A POST to `/api/inbound/email` with a JSON body:

| Field | Meaning |
|---|---|
| `to` | Your account's signed forwarding address (Setup tab). This decides which account the mail lands in |
| `from` | The sender, with or without a name |
| `cc` | Copied addresses, comma separated |
| `subject`, `text`, `html` | The mail. `text` is used when present; otherwise the words are taken from `html` |
| `messageId`, `inReplyTo`, `references` | The mail's thread headers. They keep replies in the right ticket and stop the same mail being filed twice |
| `headers` | The mail's other headers, lower-case names. Used to spot automatic mail |
| `attachments` | A list of `{ filename, mime, content }` with `content` in base64 |

And two headers: `x-inbox-time`, the time now in milliseconds, and `x-inbox-signature`, the HMAC-SHA256 (hex) of that time, a full stop, and the exact body bytes, keyed with the install's `INBOX_SECRET`. A post with a missing or wrong signature, or one more than five minutes old, is refused with 403, so a captured post cannot be sent again later. A `to` address whose signature part is wrong is refused with 404.

## Using it for real

- Set `INBOX_SECRET` to a long random value on the Inbox server and give the same value to the forwarder. Anyone with it can post mail into every account on that install, so keep it on the server only.
- Many mail servers can pipe a message to a program; point that at this script. Or connect the mailbox directly instead (see `docs/email.md`).
- The request body limit is 4 MB. Larger mails are refused; forward them without their attachments.

## Proof

`tests/example-forwarding.test.ts` runs this script against a test server with the sample mail and checks the ticket.
