import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { boot, type Booted } from "./helper";

let t: Booted;
beforeAll(async () => { t = await boot(); });
afterAll(async () => { await t.stop(); });
const KEY = "demo-harbor-bikes";

describe("website chat", () => {
  it("answers a visitor from the knowledge base, names the article, and files the conversation in the list", async () => {
    const r = await t.pub("/api/public/chat", { key: KEY, visitorKey: "visitor-hours-000001", message: "When are you open?" });
    expect(r.status).toBe(200);
    expect(r.body.reply).toContain("Tuesday to Saturday");
    expect(r.body.source).toBe("Opening hours");
    expect(r.body.needsPerson).toBe(false);
    const conv = (await t.rowsA(`SELECT * FROM conversations WHERE visitor_key = 'visitor-hours-000001'`))[0];
    expect(conv.channel).toBe("web");
    const msgs = await t.rowsA(`SELECT sender, body, source_article_id FROM messages WHERE conversation_id = $1 ORDER BY id`, [conv.id]);
    expect(msgs.map((m) => m.sender)).toEqual(["customer", "ai"]);
    expect(msgs[1].source_article_id).not.toBeNull();
    const list = (await t.call(t.cookieA, "/api/desk/conversations")).body.conversations as Array<{ id: number; channel: string }>;
    expect(list.find((c) => c.id === conv.id)?.channel).toBe("web");
  });

  it("says it does not know when no article covers the question, flags the chat for a person, and alerts staff", async () => {
    const r = await t.pub("/api/public/chat", { key: KEY, visitorKey: "visitor-unknown-1", message: "Do you rent kayaks?" });
    expect(r.body.reply).toMatch(/do not know/i);
    expect(r.body.needsPerson).toBe(true);
    expect(r.body.source).toBeNull();
    const conv = (await t.rowsA(`SELECT * FROM conversations WHERE visitor_key = 'visitor-unknown-1'`))[0];
    expect(conv.needs_person).toBe(true);
    expect((await t.rowsA(`SELECT 1 FROM alerts WHERE conversation_id = $1 AND kind = 'needs_person'`, [conv.id])).length).toBe(1);
    expect((await t.rowsA(`SELECT 1 FROM audit WHERE conversation_id = $1 AND action = 'ai_did_not_know'`, [conv.id])).length).toBe(1);
  });

  it("never answers from a draft article", async () => {
    const { saveArticle } = await import("../src/server/knowledge");
    await saveArticle(t.accountA, { title: "Kayak rental", body: "We rent kayaks for 20 dollars an hour.", state: "draft" });
    const r = await t.pub("/api/public/chat", { key: KEY, visitorKey: "visitor-unknown-2", message: "Do you rent kayaks?" });
    expect(r.body.reply).not.toContain("20 dollars");
    expect(r.body.needsPerson).toBe(true);
  });

  it("hands off when the visitor asks for a person, and the AI stays quiet after that", async () => {
    const r1 = await t.pub("/api/public/chat", { key: KEY, visitorKey: "visitor-person-1", message: "Can I talk to a real person please" });
    expect(r1.body.by).toBe("system");
    expect(r1.body.needsPerson).toBe(true);
    const r2 = await t.pub("/api/public/chat", { key: KEY, visitorKey: "visitor-person-1", message: "What are your opening hours?" });
    expect(r2.body.reply).toBe("");
    const conv = (await t.rowsA(`SELECT id FROM conversations WHERE visitor_key = 'visitor-person-1'`))[0];
    expect((await t.rowsA(`SELECT 1 FROM messages WHERE conversation_id = $1 AND sender = 'ai'`, [conv.id])).length).toBe(0);
  });

  it("lets a visitor read only their own conversation", async () => {
    await t.pub("/api/public/chat", { key: KEY, visitorKey: "visitor-read-aaa", message: "What are your opening hours?" });
    await t.pub("/api/public/chat", { key: KEY, visitorKey: "visitor-read-bbb", message: "How long is the frame warranty?" });
    const a = (await t.pub(`/api/public/chat?key=${KEY}&visitorKey=visitor-read-aaa`)).body.messages as Array<{ body: string }>;
    expect(a.length).toBe(2);
    expect(a.some((m) => /warranty/i.test(m.body))).toBe(false);
    // The second account's chat key cannot see the first account's visitor.
    expect((await t.pub(`/api/public/chat?key=demo-quill-stationery&visitorKey=visitor-read-aaa`)).body.messages).toEqual([]);
  });

  it("the chat script talks only to the install it was loaded from and writes messages as text", async () => {
    const js = await (await fetch(`${t.base}/widget.js`)).text();
    expect(js).toContain("data-chat-key");
    const hosts = [...js.matchAll(/https?:\/\/[a-z0-9.-]+/gi)].map((m) => m[0]).filter((h) => !h.includes("your-inbox.example"));
    expect(hosts).toEqual([]);
    expect(js).not.toMatch(/innerHTML/);
  });

  it("refuses an unknown chat key, a bad visitor key, an empty or too long message", async () => {
    expect((await t.pub("/api/public/chat", { key: "no-such-key-here", visitorKey: "visitor-x-12345678", message: "hi" })).status).toBe(404);
    expect((await t.pub("/api/public/chat", { key: KEY, visitorKey: "short", message: "hi" })).status).toBe(400);
    expect((await t.pub("/api/public/chat", { key: KEY, visitorKey: "visitor-x-12345678", message: "   " })).status).toBe(400);
    expect((await t.pub("/api/public/chat", { key: KEY, visitorKey: "visitor-x-12345678", message: "x".repeat(801) })).status).toBe(400);
  });

  it("in 'draft' mode gives no AI answer: the visitor is told a person will reply and a draft waits for a yes", async () => {
    const { sys } = await import("../src/server/db");
    await sys((q) => q.query(`UPDATE accounts SET web_chat_mode = 'draft' WHERE id = $1`, [t.accountA]));
    try {
      const r = await t.pub("/api/public/chat", { key: KEY, visitorKey: "visitor-draftmode", message: "What are your opening hours?" });
      expect(r.body.by).toBe("system");
      expect(r.body.reply).toMatch(/person on the team will reply/);
      const conv = (await t.rowsA(`SELECT id FROM conversations WHERE visitor_key = 'visitor-draftmode'`))[0];
      expect((await t.rowsA(`SELECT 1 FROM messages WHERE conversation_id = $1 AND sender = 'ai'`, [conv.id])).length).toBe(0);
      expect((await t.waitingDraft(conv.id)).body).toContain("Tuesday to Saturday");
    } finally { await sys((q) => q.query(`UPDATE accounts SET web_chat_mode = 'answer' WHERE id = $1`, [t.accountA])); }
  });
});
