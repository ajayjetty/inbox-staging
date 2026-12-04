import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { boot, type Booted } from "./helper";

// The real path: no stand-in word lists. The model is a fake server whose replies each test sets.
let t: Booted, reply: string | null = null, calls = 0;
const reading = (o: Record<string, unknown> = {}) => JSON.stringify({ stop: false, wants_person: false, upset: false, thanks: false, language: "en", topics: [], ...o });
beforeAll(async () => {
  t = await boot();
  delete process.env.INBOX_READER;
  process.env.ANTHROPIC_API_KEY = "made-up-key-for-a-fake-server";
  (await import("../src/server/model")).setModelFetchForTests((async (_u: unknown, init: { body: string }) => {
    const system = String(JSON.parse(init.body).system); calls++;
    if (system.startsWith("You classify")) { if (reply === null) return new Response("down", { status: 503 }); return new Response(JSON.stringify({ content: [{ type: "text", text: reply }] }), { status: 200 }); }
    return new Response(JSON.stringify({ content: [{ type: "text", text: "UNKNOWN" }] }), { status: 200 });
  }) as unknown as typeof fetch);
});
afterEach(() => { reply = reading(); });
afterAll(async () => { (await import("../src/server/model")).setModelFetchForTests(null); delete process.env.ANTHROPIC_API_KEY; process.env.INBOX_READER = "stand-in"; await t.stop(); });
const conv = async (line: string) => (await t.rowsA<any>(`SELECT * FROM conversations WHERE visitor_key = $1`, [line]))[0];
const optedOut = async (line: string) => (await import("../src/server/optOuts")).optedOut(t.accountA).then((o) => o.hasLine(line));

describe("the model reads, and code acts on its typed result (ruling R1)", () => {
  it("a stop in words no list holds is honoured because the model read it", async () => {
    reply = reading({ stop: true });
    await t.textIn({ From: "+12025550191", Body: "my wife says you lot should lose this number now" });
    expect(await optedOut("+12025550191")).toBe(true);
  });

  it("the word stop inside an ordinary sentence is not a stop when the model says it is not", async () => {
    reply = reading();
    await t.textIn({ From: "+12025550192", Body: "Does the bus stop near your shop?" });
    expect(await optedOut("+12025550192")).toBe(false);
  });

  it("an exact carrier keyword works with no model at all, and makes no call", async () => {
    reply = null; const before = calls;
    await t.textIn({ From: "+12025550193", Body: "STOP" });
    expect(await optedOut("+12025550193")).toBe(true);
    expect(calls).toBe(before);
  });

  it("when the model fails: no AI draft, marked for a person, a note to check for a stop, and no agreement recorded", async () => {
    reply = null;
    await t.textIn({ From: "+12025550194", Body: "please quit bothering me" });
    const c = await conv("+12025550194");
    expect(c.needs_person).toBe(true);
    expect((await t.rowsA(`SELECT 1 FROM drafts WHERE conversation_id = $1`, [c.id])).length).toBe(0);
    expect((await t.rowsA<{ body: string }>(`SELECT body FROM messages WHERE conversation_id = $1 AND sender = 'system'`, [c.id]))[0].body).toMatch(/asking not to be contacted/);
    expect((await t.rowsA(`SELECT 1 FROM consents WHERE address = '+12025550194' AND revoked_at IS NULL`)).length).toBe(0);
  });

  it("a malformed reading counts as no reading, never as a partial one", async () => {
    const { parseReading } = await import("../src/server/reader");
    for (const bad of ["not json", "[]", reading({ stop: "yes" }), reading({ language: "xx" }), reading({ topics: ["invented"] }), '{"stop":false}']) expect(parseReading(bad, ["legal"]).read, bad).toBe(false);
    expect(parseReading(reading({ topics: ["legal"], upset: true }), ["legal"])).toMatchObject({ read: true, upset: true, topics: ["legal"] });
  });

  it("a routing rule follows what the model read, not the words; unread, a catch-all does not take the ticket", async () => {
    const post = async (path: string, body: unknown) => (await t.call(t.cookieA, path, body)).body;
    const workshop = (await post("/api/desk/teams", { name: "Reader workshop", assignMethod: "none", members: [] })).id as number;
    const rest = (await post("/api/desk/teams", { name: "Reader rest", assignMethod: "none", members: [] })).id as number;
    await post("/api/desk/routing-rules", { name: "Flat tyres", ord: 1, conditions: { words: ["puncture"] }, actions: { teamId: workshop } });
    await post("/api/desk/routing-rules", { name: "Everything else", ord: 9, conditions: {}, actions: { teamId: rest } });
    reply = reading({ topics: ["puncture"] });
    await t.textIn({ From: "+12025550181", Body: "a nail went through my back wheel" });
    expect((await conv("+12025550181")).team_id).toBe(workshop);
    reply = reading();
    await t.textIn({ From: "+12025550182", Body: "I am not writing about a puncture, where are you?" });
    expect((await conv("+12025550182")).team_id).toBe(rest);
    reply = null;
    await t.textIn({ From: "+12025550183", Body: "puncture" });
    expect((await conv("+12025550183")).team_id).toBeNull();
  });

  it("a routing subject is not an always-a-person topic, and the other way round", async () => {
    const { readMessage } = await import("../src/server/reader");
    const { saveRules } = await import("../src/server/rules");
    await saveRules(t.accountA, { alwaysPerson: ["legal threats"] });
    reply = reading({ topics: ["puncture", "legal threats"] });
    expect(await readMessage(t.accountA, "x")).toMatchObject({ read: true, topics: ["legal threats"], about: ["puncture"] });
    reply = reading({ topics: ["puncture"] });
    expect(await readMessage(t.accountA, "x")).toMatchObject({ topics: [], about: ["puncture"] });
    await saveRules(t.accountA, { alwaysPerson: [] });
  });

  it("an order is looked up because the model read it, in any words; with no order system it is not asked for; an order the customer never gave is dropped", async () => {
    const { setConnectorForTests } = await import("../src/server/connector");
    const { readMessage } = await import("../src/server/reader");
    const runs = async (line: string) => (await t.rowsA<any>(`SELECT action, input, status FROM action_runs WHERE conversation_id = $1`, [(await conv(line)).id]));
    const eventually = async (line: string, n: number) => { for (let i = 0; i < 100 && (await runs(line)).length < n; i++) await new Promise((r) => setTimeout(r, 20)); return runs(line); };
    reply = reading({ order: "HB-7741" });
    expect(await readMessage(t.accountA, "my parcel HB-7741 never came")).not.toHaveProperty("order");
    setConnectorForTests({ async lookup() { throw new Error("nothing runs without a yes"); } } as never);
    try {
      await t.textIn({ From: "+12025550185", Body: "my parcel HB-7741 never came" });
      expect(await eventually("+12025550185", 1)).toMatchObject([{ action: "lookup_order", input: { order: "HB-7741" } }]);
      // Words that look like an order number are not one when the model says so, and an invented one is dropped.
      reply = reading({ order: null });
      expect(await readMessage(t.accountA, "in order 2000 people came")).toMatchObject({ read: true, order: null });
      reply = reading({ order: "9999" });
      expect(await readMessage(t.accountA, "where is my parcel?")).toMatchObject({ read: true, order: null });
      reply = reading({ order: 7741 });
      expect((await readMessage(t.accountA, "parcel 7741")).read).toBe(false);
    } finally { setConnectorForTests(null); }
  });

  it("on chat, an unread message gets no AI answer; a person is told", async () => {
    reply = null;
    const out = (await t.pub("/api/public/chat", { key: t.DEMO.a.chatKey, visitorKey: "reader-visitor-000001", message: "What are your opening hours?" })).body;
    expect(out).toMatchObject({ needsPerson: true, by: "system" });
    expect(out.reply).not.toMatch(/Tuesday/);
  });

  it("a real install with no model and no stand-in reads nothing, and says so", async () => {
    const key = process.env.ANTHROPIC_API_KEY; delete process.env.ANTHROPIC_API_KEY;
    try { expect(await (await import("../src/server/reader")).readMessage(t.accountA, "hello there")).toEqual({ read: false, why: "no model is set up" }); }
    finally { process.env.ANTHROPIC_API_KEY = key; }
  });
});

describe("website chat waits for a person by default (ruling R4)", () => {
  it("a new account's chat gives no AI answer until the business turns it on; a save that omits the mode does not turn it on", async () => {
    process.env.INBOX_READER = "stand-in";
    const key = process.env.ANTHROPIC_API_KEY; delete process.env.ANTHROPIC_API_KEY; // the stand-in answers from the article
    try {
      const { createAccount } = await import("../src/server/people");
      const { saveArticle } = await import("../src/server/knowledge");
      const { saveRules } = await import("../src/server/rules");
      const made = await createAccount({ name: "Waits First", ownerEmail: "owner@waits-first.example", ownerName: "Owner", password: "made-up-pass-waits" });
      await saveArticle(made.accountId!, { title: "Opening hours", body: "We are open Monday to Friday, 9am to 5pm." });
      const ask = (v: string) => t.pub("/api/public/chat", { key: made.chatKey, visitorKey: v, message: "What are your opening hours?" }).then((r) => r.body);
      const first = await ask("waits-first-visitor-01");
      expect(first.needsPerson).toBe(true);
      expect(first.reply).not.toMatch(/Monday/);
      await saveRules(made.accountId!, { tone: "calm", neverSay: [], alwaysPerson: [] });
      expect((await ask("waits-first-visitor-02")).reply).not.toMatch(/Monday/);
      await saveRules(made.accountId!, { tone: "calm", neverSay: [], alwaysPerson: [], webChatMode: "answer" });
      expect((await ask("waits-first-visitor-03")).reply).toMatch(/Monday/);
    } finally { delete process.env.INBOX_READER; process.env.ANTHROPIC_API_KEY = key; }
  });
});

describe("erasing keeps a stop, and can be undone during the hold (ruling R2)", () => {
  it("an undo brings everything back; a person who stopped on a plug-in channel stays stopped after erasure", async () => {
    process.env.INBOX_READER = "stand-in";
    try {
      await t.mailIn({ from: "Undo Case <undo.case@example.com>", subject: "Undo", text: "How long is the warranty on a frame?" });
      const c = (await t.rowsA<any>(`SELECT id, customer_id FROM conversations WHERE visitor_email = 'undo.case@example.com'`))[0];
      expect((await t.call(t.cookieA, `/api/desk/customers/${c.customer_id}/erase`, { confirm: "delete" })).body.ok).toBe(true);
      expect((await t.rowsA(`SELECT 1 FROM conversations WHERE id = $1`, [c.id])).length).toBe(0);
      const e = (await t.call(t.cookieA, "/api/desk/erasures")).body.erasures[0];
      expect((await t.call(t.cookieB, `/api/desk/erasures/${e.id}/restore`, {})).body.ok).toBe(false);
      expect((await t.call(t.cookieA, `/api/desk/erasures/${e.id}/restore`, {})).body).toEqual({ ok: true });
      expect((await t.rowsA<any>(`SELECT visitor_email FROM conversations WHERE id = $1`, [c.id]))[0].visitor_email).toBe("undo.case@example.com");
      expect((await t.rowsA(`SELECT 1 FROM customers WHERE email = 'undo.case@example.com'`)).length).toBe(1);
      expect((await t.call(t.cookieA, "/api/desk/audit/verify")).body.ok).toBe(true);
      const { suppress, isSuppressed } = await import("../src/server/privacy");
      const { withAccount } = await import("../src/server/db");
      await withAccount(t.accountA, (q) => suppress(q, t.accountA, "postbox", "@Quiet_One"));
      expect(await withAccount(t.accountA, (q) => isSuppressed(q, t.accountA, "postbox", "@quiet_one"))).toBe(true);
      expect(await withAccount(t.accountA, (q) => isSuppressed(q, t.accountA, "postbox", "@someone"))).toBe(false);
    } finally { delete process.env.INBOX_READER; }
  });
});
