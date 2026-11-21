import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { boot, type Booted } from "./helper";

let t: Booted;
beforeAll(async () => { t = await boot(); });
afterAll(async () => { await t.stop(); });
const KEY = "demo-harbor-bikes";

describe("drafts: the model drafts, a person sends, edits or discards", () => {
  it("each inbound email gets a draft that names the article it came from, shown with the conversation", async () => {
    const r = await t.mailIn({ from: "vera@example.com", text: "How long does a standard service take?" });
    const got = (await t.call(t.cookieA, `/api/desk/conversations/${r.body.conversationId}`)).body;
    expect(got.drafts.length).toBe(1);
    expect(got.drafts[0]).toMatchObject({ made_by: "model", source_title: "Repairs and service" });
    expect(got.drafts[0].body).toContain("two working days");
  });

  it("when no article covers the question the draft says nothing it cannot back, and is marked as having no source", async () => {
    const r = await t.mailIn({ from: "walt@example.com", text: "Do you buy second-hand unicycles?" });
    const d = await t.waitingDraft(r.body.conversationId);
    expect(d.source_article_id).toBeNull();
    expect(d.body).toMatch(/looking into this/);
    expect(d.body).not.toMatch(/unicycle/i);
  });

  it("a discarded draft is gone from the queue, nothing was sent, and it cannot be sent afterwards", async () => {
    const r = await t.mailIn({ from: "xan@example.com", text: "Can I return an unused item?" });
    const d = await t.waitingDraft(r.body.conversationId);
    expect((await t.call(t.cookieA, `/api/desk/drafts/${d.id}/discard`, {})).body.ok).toBe(true);
    expect(await t.waitingDraft(r.body.conversationId)).toBeUndefined();
    expect((await t.call(t.cookieA, `/api/desk/drafts/${d.id}/send`, {})).body.sent).toBe(false);
    expect((await t.rowsA(`SELECT 1 FROM outbox WHERE recipient = 'xan@example.com'`)).length).toBe(0);
  });

  it("a person can ask for a fresh draft, which replaces the old one", async () => {
    const r = await t.mailIn({ from: "yuki@example.com", text: "Can I return an unused item?" });
    const first = await t.waitingDraft(r.body.conversationId);
    const again = (await t.call(t.cookieA, `/api/desk/conversations/${r.body.conversationId}/draft`, {})).body.draftId;
    expect(again).not.toBe(first.id);
    expect((await t.rowsA(`SELECT status FROM drafts WHERE id = $1`, [first.id]))[0].status).toBe("superseded");
  });

  it("an empty reply is refused", async () => {
    const r = await t.mailIn({ from: "zed@example.com", text: "Can I return an unused item?" });
    expect((await t.call(t.cookieA, `/api/desk/conversations/${r.body.conversationId}/reply`, { body: "   " })).body.sent).toBe(false);
  });
});

describe("take over: a person takes a website chat from the AI", () => {
  it("after a take-over the AI stops answering; the person's reply reaches the visitor's page; handing back lets the AI answer again", async () => {
    const v = "visitor-takeover-1";
    expect((await t.pub("/api/public/chat", { key: KEY, visitorKey: v, message: "What are your opening hours?" })).body.by).toBe("ai");
    const conv = (await t.rowsA(`SELECT id FROM conversations WHERE visitor_key = $1`, [v]))[0].id;
    expect((await t.call(t.cookieA, `/api/desk/conversations/${conv}/takeover`, { take: true })).body.ok).toBe(true);

    const quiet = await t.pub("/api/public/chat", { key: KEY, visitorKey: v, message: "How long is the frame warranty?" });
    expect(quiet.body.reply).toBe("");
    expect((await t.rowsA(`SELECT 1 FROM messages WHERE conversation_id = $1 AND sender = 'ai'`, [conv])).length).toBe(1);

    const sent = await t.call(t.cookieA, `/api/desk/conversations/${conv}/reply`, { body: "Hello, Maya here. Frames have a five year warranty." });
    expect(sent.body).toMatchObject({ sent: true, carrier: "web" });
    const page = (await t.pub(`/api/public/chat?key=${KEY}&visitorKey=${v}`)).body.messages as Array<{ from: string; body: string }>;
    expect(page.at(-1)).toMatchObject({ from: "person", body: "Hello, Maya here. Frames have a five year warranty." });
    // A reply in a web chat never leaves the machine.
    expect((await t.rowsA(`SELECT 1 FROM outbox`)).length).toBe(0);

    await t.call(t.cookieA, `/api/desk/conversations/${conv}/takeover`, { take: false });
    expect((await t.pub("/api/public/chat", { key: KEY, visitorKey: v, message: "Can I return an unused item?" })).body.by).toBe("ai");
  });

  it("a person in another account cannot take the chat over", async () => {
    const conv = (await t.rowsA(`SELECT id FROM conversations WHERE visitor_key = 'visitor-takeover-1'`))[0].id;
    expect((await t.call(t.cookieB, `/api/desk/conversations/${conv}/takeover`, { take: true })).body.ok).toBe(false);
  });
});

describe("the audit trail", () => {
  it("records message in, draft, edit, yes and send, with who did each, in order", async () => {
    const r = await t.mailIn({ from: "abe@example.com", text: "Can I return an unused item?" });
    const d = await t.waitingDraft(r.body.conversationId);
    await t.call(t.cookieA, `/api/desk/drafts/${d.id}/send`, { body: "Yes, within 30 days with the receipt." });
    const trail = await t.rowsA<{ actor: string; action: string }>(`SELECT actor, action FROM audit WHERE conversation_id = $1 ORDER BY id`, [r.body.conversationId]);
    expect(trail.map((x) => x.action)).toEqual(["message_in", "alert_raised", "draft_made", "draft_edited", "yes_given", "sent"]);
    expect(trail.map((x) => x.actor)).toEqual(["customer", "system", "model", `person:${t.userA}`, `person:${t.userA}`, `person:${t.userA}`]);
    const shown = (await t.call(t.cookieA, "/api/desk/audit")).body.audit as Array<{ action: string }>;
    expect(shown[0].action).toBe("sent");
  });

  it("records a refusal, a discard, a take-over and a hand-back", async () => {
    const r = await t.mailIn({ from: "bea@example.com", text: "Can I return an unused item?" });
    const d = await t.waitingDraft(r.body.conversationId);
    await t.call(t.cookieA, `/api/desk/drafts/${d.id}/discard`, {});
    await t.call(t.cookieA, `/api/desk/conversations/${r.body.conversationId}/takeover`, { take: true });
    await t.call(t.cookieA, `/api/desk/conversations/${r.body.conversationId}/takeover`, { take: false });
    await t.mailIn({ from: "bea@example.com", subject: "unsubscribe", text: "unsubscribe" });
    await t.call(t.cookieA, `/api/desk/conversations/${r.body.conversationId}/reply`, { body: "One last thing" });
    const actions = (await t.rowsA<{ action: string }>(`SELECT action FROM audit WHERE conversation_id = $1 ORDER BY id`, [r.body.conversationId])).map((x) => x.action);
    for (const a of ["draft_discarded", "taken_over", "handed_back", "opted_out", "yes_given", "send_refused"]) expect(actions, a).toContain(a);
  });

  it("is walled like everything else and cannot be changed through the API", async () => {
    const a = (await t.call(t.cookieA, "/api/desk/audit")).body.audit as Array<{ id: number }>;
    const b = (await t.call(t.cookieB, "/api/desk/audit")).body.audit as Array<{ id: number }>;
    expect(a.some((x) => b.some((y) => y.id === x.id))).toBe(false);
    // There is no address that writes to the audit trail: the rule table has no line for it.
    expect((await t.call(t.cookieA, "/api/desk/audit", { action: "sent" })).status).toBe(403);
  });
});

describe("the enquiry form", () => {
  it("files an enquiry as an email conversation with a draft and alerts staff", async () => {
    const r = await t.pub("/api/public/enquiry", { key: KEY, name: "Cleo Banda", email: "Cleo.Banda@example.com", message: "How long is the warranty on a frame?" });
    expect(r.body.ok).toBe(true);
    const conv = (await t.rowsA(`SELECT * FROM conversations WHERE visitor_email = 'cleo.banda@example.com'`))[0];
    expect(conv).toMatchObject({ channel: "email", visitor_name: "Cleo Banda", subject: "Website enquiry" });
    expect((await t.waitingDraft(conv.id)).body).toContain("five year");
    expect((await t.rowsA(`SELECT 1 FROM alerts WHERE conversation_id = $1`, [conv.id])).length).toBe(1);
  });

  it("drops a robot that fills in the hidden field, without saying so", async () => {
    const r = await t.pub("/api/public/enquiry", { key: KEY, email: "robot@example.com", message: "buy now", leave_blank: "x" });
    expect(r.body.ok).toBe(true);
    expect((await t.rowsA(`SELECT 1 FROM conversations WHERE visitor_email = 'robot@example.com'`)).length).toBe(0);
  });

  it("refuses an enquiry with no email or no message, or an unknown key", async () => {
    expect((await t.pub("/api/public/enquiry", { key: KEY, email: "not-an-email", message: "hi" })).status).toBe(400);
    expect((await t.pub("/api/public/enquiry", { key: KEY, email: "dov@example.com", message: "" })).status).toBe(400);
    expect((await t.pub("/api/public/enquiry", { key: "no-such-key-here", email: "dov@example.com", message: "hi" })).status).toBe(404);
  });
});

describe("staff alerts", () => {
  it("a new conversation raises one alert, with no outside call, and opening the conversation clears it", async () => {
    const realFetch = globalThis.fetch;
    const outside: string[] = [];
    globalThis.fetch = (async (input: any, init?: any) => { const url = String(input?.url ?? input); if (!url.startsWith(t.base)) outside.push(url); return realFetch(input, init); }) as typeof fetch;
    try {
      const r = await t.mailIn({ from: "eve@example.com", text: "Do you ship parts?" });
      await t.mailIn({ from: "eve@example.com", text: "Hello? Do you ship parts?" });
      const alerts = await t.rowsA(`SELECT kind, seen, carrier FROM alerts WHERE conversation_id = $1 ORDER BY id`, [r.body.conversationId]);
      expect(alerts.map((a) => a.kind)).toEqual(["new_conversation", "new_message"]);
      expect(alerts.every((a) => a.carrier === "in-app" && !a.seen)).toBe(true);
      await t.call(t.cookieA, `/api/desk/conversations/${r.body.conversationId}`);
      expect((await t.rowsA(`SELECT 1 FROM alerts WHERE conversation_id = $1 AND NOT seen`, [r.body.conversationId])).length).toBe(0);
      expect(outside).toEqual([]);
    } finally { globalThis.fetch = realFetch; }
  });

  it("does not raise the same alert about the same conversation twice in a row", async () => {
    const r = await t.mailIn({ from: "finn@example.com", text: "Do you ship parts?" });
    for (let i = 0; i < 3; i++) await t.mailIn({ from: "finn@example.com", text: `Still waiting ${i}` });
    expect((await t.rowsA(`SELECT 1 FROM alerts WHERE conversation_id = $1 AND kind = 'new_message'`, [r.body.conversationId])).length).toBe(1);
  });
});
