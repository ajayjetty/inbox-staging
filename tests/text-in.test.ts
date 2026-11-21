import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { boot, type Booted } from "./helper";

let t: Booted;
beforeAll(async () => { t = await boot(); });
afterAll(async () => { await t.stop(); });

describe("text in", () => {
  it("files a signed text to the account's line as a conversation with a draft, and answers the carrier with nothing", async () => {
    const r = await t.textIn({ From: "+12025550161", Body: "Do you ship complete bikes?" });
    expect(r.status).toBe(200);
    expect(r.text).toBe("<Response></Response>");
    const conv = (await t.rowsA(`SELECT * FROM conversations WHERE channel = 'text' AND visitor_key = '+12025550161'`))[0];
    expect(conv.visitor_phone).toBe("+12025550161");
    expect((await t.waitingDraft(conv.id)).body).toContain("We do not ship complete bikes");
    expect((await t.rowsA(`SELECT 1 FROM outbox`)).length).toBe(0);
  });

  it("refuses a text with no signature or a wrong one, always", async () => {
    const before = (await t.rowsA(`SELECT count(*)::int AS n FROM messages`))[0].n;
    expect((await t.textIn({ From: "+12025550162", Body: "hello" }, false)).status).toBe(403);
    expect((await t.textIn({ From: "+12025550162", Body: "hello" }, "bm90IGEgcmVhbCBzaWduYXR1cmU=")).status).toBe(403);
    expect((await t.rowsA(`SELECT count(*)::int AS n FROM messages`))[0].n).toBe(before);
  });

  it("refuses every text when no carrier token is set: nothing is trusted by default", async () => {
    const token = process.env.TWILIO_AUTH_TOKEN;
    delete process.env.TWILIO_AUTH_TOKEN;
    try { expect((await t.textIn({ From: "+12025550163", Body: "hello" })).status).toBe(403); }
    finally { process.env.TWILIO_AUTH_TOKEN = token; }
  });

  it("drops a text to a line no account owns", async () => {
    const r = await t.textIn({ From: "+12025550164", To: "+12025550199", Body: "wrong number" });
    expect(r.status).toBe(200);
    expect((await t.rowsA(`SELECT 1 FROM conversations WHERE visitor_key = '+12025550164'`)).length).toBe(0);
    expect((await t.rowsB(`SELECT 1 FROM conversations WHERE visitor_key = '+12025550164'`)).length).toBe(0);
  });

  it("sends each line's texts to its own account", async () => {
    await t.textIn({ From: "+12025550165", To: t.DEMO.b.textLine, Body: "Is delivery free?" });
    expect((await t.rowsB(`SELECT 1 FROM conversations WHERE visitor_key = '+12025550165'`)).length).toBe(1);
    expect((await t.rowsA(`SELECT 1 FROM conversations WHERE visitor_key = '+12025550165'`)).length).toBe(0);
  });

  it("takes the same text once when the carrier posts it twice", async () => {
    await t.textIn({ From: "+12025550166", Body: "Are you open Sunday?", MessageSid: "SMsame" });
    await t.textIn({ From: "+12025550166", Body: "Are you open Sunday?", MessageSid: "SMsame" });
    expect((await t.rowsA(`SELECT 1 FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE c.visitor_key = '+12025550166' AND m.sender = 'customer'`)).length).toBe(1);
  });
});
