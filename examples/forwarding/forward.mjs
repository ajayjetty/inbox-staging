// A forwarder: reads one email (a .eml file, or standard input) and posts it to Inbox, signed.
//   INBOX_URL=http://localhost:4100 INBOX_SECRET=... INBOX_ADDRESS=harbor-bikes.1.xxxxxxxxxx@in.example.com \
//     node examples/forwarding/forward.mjs message.eml
// Point your mail server's "pipe to a program" rule at this, or run it from a script that watches a folder.
// It needs only Node and the mailparser package that Inbox already installs.
import crypto from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { simpleParser } = require("mailparser");

const url = process.env.INBOX_URL || "http://localhost:4100";
const secret = process.env.INBOX_SECRET;
const address = process.env.INBOX_ADDRESS;
if (!secret || !address) { console.error("Set INBOX_SECRET (the same value Inbox runs with) and INBOX_ADDRESS (the forwarding address on the Setup tab)."); process.exit(2); }

const raw = readFileSync(process.argv[2] || 0);
const mail = await simpleParser(raw);
const headers = {};
for (const [k, v] of mail.headers) if (typeof v === "string") headers[k.toLowerCase()] = v;

const body = JSON.stringify({
  to: address,
  from: mail.from?.text ?? "",
  cc: mail.cc?.text ?? "",
  subject: mail.subject ?? "",
  text: mail.text ?? "",
  html: typeof mail.html === "string" ? mail.html : undefined,
  messageId: mail.messageId,
  inReplyTo: mail.inReplyTo,
  references: mail.references,
  headers,
  attachments: (mail.attachments ?? []).filter((a) => !a.related).map((a) => ({ filename: a.filename, mime: a.contentType, content: a.content.toString("base64") })),
});
// The signature is an HMAC-SHA256 of the exact bytes posted, with the install's secret.
const signature = crypto.createHmac("sha256", secret).update(body).digest("hex");
const res = await fetch(`${url}/api/inbound/email`, { method: "POST", headers: { "content-type": "application/json", "x-inbox-signature": signature }, body });
console.log(res.status, await res.text());
process.exit(res.ok ? 0 : 1);
