// A whole messaging channel for Inbox in one file.
//
// "Postbox" is a made-up messaging service. People there have handles like @rider_jo, a business has one too, and
// the service calls your server when someone writes to you. Swap the details for a real service and this is the work.
//
// Start Inbox with it:
//   INBOX_PLUGINS=examples/custom-channel/postbox-channel.mjs POSTBOX_SECRET=... npm start
// Then, in the desk under Setup, set your Postbox handle as the line for this channel, and tell the service to send
// messages to   https://your-inbox.example/api/inbound/channel/postbox
//
// What you write: check the request, read it, send one message, say what to answer the service.
// What you get without writing it: one list with every other channel, drafts, the yes before anything is sent,
// send-once, opt-outs, the record of agreement, delivery marks and the audit trail.
import crypto from "node:crypto";

const secret = () => process.env.POSTBOX_SECRET || "";
const token = () => process.env.POSTBOX_TOKEN || "";
const base = () => process.env.POSTBOX_API_BASE || "https://api.postbox.example";
const clean = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const sameText = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** @type {import("../../src/server/channels").ChannelPlugin} */
const postbox = {
  name: "postbox",            // stored on each conversation: lower-case letters, digits, underscores
  label: "Postbox",           // what staff see
  addressKind: "handle",      // "phone" would share the phone opt-out list with texting; a handle keeps its own
  replyWindowHours: 48,       // this service only lets a business reply within two days of the customer's last message
  maxMedia: 0,                // no pictures

  // True when the keys for real sending are set. Without them, approved replies go to the local catcher.
  configured: () => !!(secret() && token()),

  // 1. Did the service really send this? The service signs the exact body with a secret you share.
  //    Nothing in the request is read unless this says yes.
  verify(req) {
    if (!secret()) return { ok: false, reason: "POSTBOX_SECRET is not set, so no message can be trusted" };
    const given = String(req.headers["x-postbox-signature"] ?? "");
    const want = crypto.createHmac("sha256", secret()).update(req.rawBody).digest("hex");
    return given && sameText(given, want) ? { ok: true } : { ok: false, reason: "the signature did not match" };
  },

  // 2. Read it. One call may carry several messages and several delivery reports.
  //    `line` is your handle (it decides which account the message is for), `from` is the customer's.
  parse(req) {
    const messages = [], statuses = [];
    for (const e of Array.isArray(req.body?.events) ? req.body.events : []) {
      if (e?.kind === "message" && clean(e.text, 4000)) {
        messages.push({ line: clean(e.to, 60), from: clean(e.from, 60), body: clean(e.text, 4000), id: clean(e.id, 200) || undefined, name: clean(e.from_name, 120) || undefined });
      }
      if (e?.kind === "receipt" && ["delivered", "read", "failed"].includes(e.state)) {
        statuses.push({ providerId: clean(e.message_id, 200), status: e.state, line: clean(e.to, 60), note: clean(e.reason, 200) || undefined });
      }
    }
    return { messages, statuses };
  },

  // 3. Send one message to one person. Only Inbox's send door calls this, after a person's yes.
  async send(m) {
    const res = await fetch(`${base()}/v1/messages`, {
      method: "POST", signal: AbortSignal.timeout(30_000),
      headers: { authorization: `Bearer ${token()}`, "content-type": "application/json" },
      body: JSON.stringify({ from: m.from, to: m.to, text: m.body }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.id) return { ok: true, id: String(data.id) };
    // `refusal: true` means the service will never take this message (blocked, window closed): do not retry.
    return { ok: false, error: clean(data.error, 200) || `Postbox answered ${res.status}`, refusal: res.status === 403 || res.status === 422 };
  },

  // 4. What to answer the service after a call. This never goes to the customer.
  answer: { type: "application/json", body: '{"received":true}' },
};

export default function plugin({ registerChannel }) { registerChannel(postbox); }
