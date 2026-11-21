# Inbox client for JavaScript

One file, no dependencies: `inbox-client.mjs` (types in `inbox-client.d.ts`). Copy it into your project. It is not published to a package registry.

```js
import { InboxClient, InboxError } from "./inbox-client.mjs";

const inbox = new InboxClient({ url: "https://your-inbox.example", key: process.env.INBOX_KEY });

// Read
for await (const c of inbox.conversations.all({ status: "open" })) console.log(c.id, c.subject);
const one = await inbox.conversations.get(42);            // with its messages
const person = await inbox.customers.findByEmail("ines.varga@example.com");

// File a message that reached you somewhere else. Nothing is sent. Safe to retry.
const { conversation_id } = await inbox.conversations.file({
  channel: "email", externalId: "order-form-7781", subject: "Warranty question",
  message: "How long is the warranty on a frame?", customer: { name: "Ines Varga", email: "ines.varga@example.com" },
});

// Leave a suggested reply. A person in the desk sends it, or does not.
await inbox.conversations.leaveDraft(conversation_id, "Hello Ines, frames carry a five year warranty.");
await inbox.conversations.addNote(conversation_id, "Order 7781 was placed on the old site.");

// Errors carry the server's own words
try { await inbox.articles.get(999999); } catch (e) { if (e instanceof InboxError) console.log(e.status, e.code, e.message); }
```

There is no `send`. The API has no address that sends to a customer, so the client has no method for it.

Keep the key on a server. A read that is told "too many requests" waits and tries again (twice by default). A write is never repeated by the client.

Tests: `tests/client.test.ts` in the repository runs every method against a real server on made-up data, and checks the client has a method for every address in the API description.
