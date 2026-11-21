import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { boot, type Booted } from "./helper";

let t: Booted;
let calls: Array<{ to: string; body: string }> = [];
beforeAll(async () => {
  t = await boot();
  const { setCarrierForTests } = await import("../src/server/carriers");
  setCarrierForTests({ name: "fake", async send(m) { calls.push({ to: m.to, body: m.body }); return { ok: true, id: `fake-${calls.length}` }; } });
});
afterAll(async () => { (await import("../src/server/carriers")).setCarrierForTests(null); await t.stop(); });

const account = () => ({ id: t.accountA, name: "Harbor Bikes", text_line: "+12025550100" });

describe("nothing goes to a customer without a yes", () => {
  it("every inbound path leaves the carrier untouched: a draft is not a send", async () => {
    calls = [];
    await t.mailIn({ from: "fay@example.com", text: "Can I return an unused item?" });
    await t.textIn({ From: "+12025550171", Body: "Are you open on Sunday?" });
    await t.pub("/api/public/chat", { key: "demo-harbor-bikes", visitorKey: "visitor-nosend-1", message: "Do you ship parts?" });
    await t.pub("/api/public/enquiry", { key: "demo-harbor-bikes", name: "Gus", email: "gus@example.com", message: "How long is the warranty?" });
    expect(calls).toEqual([]);
    expect((await t.rowsA(`SELECT 1 FROM sent_messages`)).length).toBe(0);
  });

  it("the door refuses with no approval, an empty one, or one that names nobody", async () => {
    const { sendToCustomer } = await import("../src/server/sendDoor");
    const r = await t.mailIn({ from: "hal@example.com", text: "Can I return an unused item?" });
    const draft = await t.waitingDraft(r.body.conversationId);
    const order = { account: account(), channel: "email" as const, to: "hal@example.com", body: draft.body, conversationId: r.body.conversationId, inReplyTo: draft.in_reply_to };
    calls = [];
    for (const approval of [undefined, null, {}, { by: "pressed" }, { by: "pressed", userId: 0, draftId: draft.id }, { by: "pressed", userId: t.userA, draftId: 0 }, { by: "said", said: "send it" }, { by: "scheduled", taskId: 1 }]) {
      const out = await sendToCustomer({ ...order, approval: approval as never });
      expect(out.sent, JSON.stringify(approval)).toBe(false);
      expect(out.refused).toMatch(/Nothing was sent/);
    }
    expect(calls).toEqual([]);
  });

  it("the door refuses a yes that is not on record for that draft, and words that differ from the approved words", async () => {
    const { sendToCustomer } = await import("../src/server/sendDoor");
    const r = await t.mailIn({ from: "ivy@example.com", text: "Can I return an unused item?" });
    const draft = await t.waitingDraft(r.body.conversationId);
    const order = { account: account(), channel: "email" as const, to: "ivy@example.com", conversationId: r.body.conversationId, inReplyTo: draft.in_reply_to };
    calls = [];
    // Nobody has approved this draft yet: a caller that only claims a yes gets nothing.
    expect((await sendToCustomer({ ...order, body: draft.body, approval: { by: "pressed", userId: t.userA, draftId: draft.id } })).sent).toBe(false);
    // A real yes for these words does not cover other words.
    await t.rowsA(`UPDATE drafts SET approved_by = $2 WHERE id = $1`, [draft.id, t.userA]);
    expect((await sendToCustomer({ ...order, body: "Different words entirely.", approval: { by: "pressed", userId: t.userA, draftId: draft.id } })).sent).toBe(false);
    // Nor a draft from another conversation.
    expect((await sendToCustomer({ ...order, conversationId: r.body.conversationId + 999, body: draft.body, approval: { by: "pressed", userId: t.userA, draftId: draft.id } })).sent).toBe(false);
    expect(calls).toEqual([]);
  });

  it("the door takes one person, never a list", async () => {
    const { sendToCustomer } = await import("../src/server/sendDoor");
    const r = await t.mailIn({ from: "jo@example.com", text: "Can I return an unused item?" });
    const draft = await t.waitingDraft(r.body.conversationId);
    await t.rowsA(`UPDATE drafts SET approved_by = $2 WHERE id = $1`, [draft.id, t.userA]);
    const order = { account: account(), channel: "email" as const, body: draft.body, conversationId: r.body.conversationId, inReplyTo: draft.in_reply_to, approval: { by: "pressed" as const, userId: t.userA, draftId: draft.id } };
    calls = [];
    expect((await sendToCustomer({ ...order, to: ["jo@example.com", "kit@example.com"] })).refused).toMatch(/one person at a time/);
    expect((await sendToCustomer({ ...order, to: "jo@example.com, kit@example.com" })).refused).toMatch(/one person at a time/);
    expect((await sendToCustomer({ ...order, to: [] })).sent).toBe(false);
    expect(calls).toEqual([]);
  });

  it("a signed-in person pressing Send is the yes: exactly one message goes, to that customer, with the approved words", async () => {
    const r = await t.mailIn({ from: "lou@example.com", subject: "Returns", text: "Can I return an unused item?" });
    const draft = await t.waitingDraft(r.body.conversationId);
    calls = [];
    const out = await t.call(t.cookieA, `/api/desk/drafts/${draft.id}/send`, {});
    expect(out.body.sent).toBe(true);
    expect(calls).toEqual([{ to: "lou@example.com", body: draft.body }]);
    expect((await t.rowsA(`SELECT status, approved_by FROM drafts WHERE id = $1`, [draft.id]))[0]).toEqual({ status: "sent", approved_by: t.userA });
    const thread = await t.rowsA(`SELECT sender, body FROM messages WHERE conversation_id = $1 ORDER BY id`, [r.body.conversationId]);
    expect(thread.at(-1)).toEqual({ sender: "person", body: draft.body });
  });

  it("an edit before the yes sends the edited words", async () => {
    const r = await t.mailIn({ from: "mo@example.com", text: "Can I return an unused item?" });
    const draft = await t.waitingDraft(r.body.conversationId);
    calls = [];
    const out = await t.call(t.cookieA, `/api/desk/drafts/${draft.id}/send`, { body: "Hi Mo, yes, within 30 days with the receipt." });
    expect(out.body.sent).toBe(true);
    expect(calls[0].body).toBe("Hi Mo, yes, within 30 days with the receipt.");
    expect((await t.rowsA(`SELECT 1 FROM audit WHERE conversation_id = $1 AND action = 'draft_edited'`, [r.body.conversationId])).length).toBe(1);
  });

  it("nobody who is not signed in can send, and a request without the app's header is refused", async () => {
    const r = await t.mailIn({ from: "ned@example.com", text: "Can I return an unused item?" });
    const draft = await t.waitingDraft(r.body.conversationId);
    calls = [];
    const noCookie = await fetch(`${t.base}/api/desk/drafts/${draft.id}/send`, { method: "POST", headers: { "content-type": "application/json", "x-inbox": "1" }, body: "{}" });
    expect(noCookie.status).toBe(401);
    const noHeader = await fetch(`${t.base}/api/desk/drafts/${draft.id}/send`, { method: "POST", headers: { "content-type": "application/json", cookie: t.cookieA }, body: "{}" });
    expect(noHeader.status).toBe(403);
    expect(calls).toEqual([]);
  });

  it("only the send door calls a carrier, and no file calls a mail or text service directly", () => {
    const files = readdirSync("src/server").map((f) => [f, readFileSync(`src/server/${f}`, "utf8")] as const);
    expect(files.filter(([, src]) => /carrierFor\(|\.send\(\{/.test(src)).map(([f]) => f).sort()).toEqual(["carriers.ts", "sendDoor.ts"]);
    // The text carrier's address now lives in its channel plug-in, which only the send door reaches, through carriers.ts.
    expect(files.filter(([, src]) => /api\.resend\.com|api\.twilio\.com|graph\.facebook\.com/.test(src)).map(([f]) => f).sort()).toEqual(["carriers.ts", "channels.ts"]);
    expect(files.filter(([f, src]) => f !== "channels.ts" && /\b(plugin|p|textChannel|whatsappChannel)\.send\(/.test(src)).map(([f]) => f)).toEqual(["carriers.ts"]);
  });
});

describe("the local catcher", () => {
  it("with no carrier keys an approved message lands in the catcher table and no network call is made", async () => {
    (await import("../src/server/carriers")).setCarrierForTests(null);
    const realFetch = globalThis.fetch;
    const outside: string[] = [];
    globalThis.fetch = (async (input: any, init?: any) => { const url = String(input?.url ?? input); if (!url.startsWith(t.base)) { outside.push(url); throw new Error("no outside calls in tests"); } return realFetch(input, init); }) as typeof fetch;
    try {
      const r = await t.mailIn({ from: "oz@example.com", subject: "Hours", text: "What are your opening hours?" });
      const draft = await t.waitingDraft(r.body.conversationId);
      const out = await t.call(t.cookieA, `/api/desk/drafts/${draft.id}/send`, {});
      expect(out.body).toMatchObject({ sent: true, carrier: "catcher" });
      const caught = (await t.rowsA(`SELECT channel, recipient, subject, body FROM outbox ORDER BY id DESC LIMIT 1`))[0];
      expect(caught).toEqual({ channel: "email", recipient: "oz@example.com", subject: "Re: Hours", body: draft.body });
      expect(outside).toEqual([]);
    } finally { globalThis.fetch = realFetch; }
  });

  it("stays the catcher even with carrier keys set, until live sending is switched on by name", async () => {
    const { carrierFor } = await import("../src/server/carriers");
    process.env.RESEND_API_KEY = "made-up"; process.env.INBOX_FROM_EMAIL = "desk@example.com"; process.env.TWILIO_ACCOUNT_SID = "made-up";
    try {
      expect(carrierFor("email").name).toBe("catcher");
      expect(carrierFor("text").name).toBe("catcher");
      process.env.INBOX_LIVE_SEND = "true";
      expect(carrierFor("email").name).toBe("catcher");
    } finally { delete process.env.RESEND_API_KEY; delete process.env.INBOX_FROM_EMAIL; delete process.env.TWILIO_ACCOUNT_SID; delete process.env.INBOX_LIVE_SEND; }
  });
});
