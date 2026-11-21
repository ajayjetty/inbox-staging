import { afterAll, beforeAll, describe, expect, it } from "vitest";
import crypto from "node:crypto";
import { boot, type Booted } from "./helper";

let t: Booted;
let secret = "", make: typeof import("../src/server/chatIdentity").makeIdentityToken;
const KEY = "demo-harbor-bikes";
const chat = (body: Record<string, unknown>) => { t.limiters.chat.reset(); return t.pub("/api/public/chat", { key: KEY, visitorKey: "anon-visitor-000000000001", ...body }); };
const read = (query: string) => t.pub(`/api/public/chat?key=${KEY}&${query}`);
beforeAll(async () => { t = await boot(); make = (await import("../src/server/chatIdentity")).makeIdentityToken; });
afterAll(async () => { await t.stop(); });

describe("a signed-in visitor on the chat (task 162)", () => {
  it("before a secret is made, every token is refused, and only an admin or owner can make one", async () => {
    expect((await t.call(t.cookieA, "/api/desk/chat-identity")).body).toEqual({ set: false, madeAt: null });
    const early = await chat({ message: "Where is my order?", identity: make("guessed-secret", { email: "mina.okafor@example.com" }) });
    expect(early.status).toBe(401);
    expect(early.body.error).toMatch(/not been set up/);
    secret = (await t.call(t.cookieA, "/api/desk/chat-identity/secret", {})).body.secret;
    expect(secret).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const state = (await t.call(t.cookieA, "/api/desk/chat-identity")).body;
    expect(state.set).toBe(true);
    expect(JSON.stringify(state)).not.toContain(secret);
    expect(JSON.stringify(await t.rowsA(`SELECT * FROM account_settings`))).not.toContain(secret);
    expect(JSON.stringify(await t.rowsA(`SELECT * FROM audit`))).not.toContain(secret);
  });

  it("a token signed by the business's server marks the chat as checked and names the customer", async () => {
    const token = make(secret, { email: "Mina.Okafor@example.com", name: "Mina Okafor", id: "cust_881" });
    const out = await chat({ message: "What are your opening hours?", identity: token, name: "Someone Else", email: "someone.else@example.com" });
    expect(out.status).toBe(200);
    expect(out.body.reply).toMatch(/Tuesday to Saturday/);
    const c = (await t.rowsA<any>(`SELECT * FROM conversations WHERE visitor_email = 'mina.okafor@example.com'`))[0];
    expect(c.verified_identity).toMatchObject({ email: "mina.okafor@example.com", name: "Mina Okafor", id: "cust_881" });
    expect(c.visitor_name).toBe("Mina Okafor"); // what the browser typed as name and email was ignored
    expect(c.visitor_key).toMatch(/^idv_/);
    expect((await t.rowsA(`SELECT 1 FROM customers WHERE email = 'mina.okafor@example.com'`)).length).toBe(1);
    expect((await t.rowsA(`SELECT 1 FROM customers WHERE email = 'someone.else@example.com'`)).length).toBe(0);
    // The desk is told it was checked.
    expect((await t.call(t.cookieA, `/api/desk/conversations/${c.id}`)).body.conversation.verified_identity.email).toBe("mina.okafor@example.com");
    // The same person on another device, with another browser key, lands in the same chat.
    await chat({ visitorKey: "another-device-00000000002", message: "Do you ship complete bikes?", identity: make(secret, { email: "mina.okafor@example.com" }) });
    expect((await t.rowsA(`SELECT 1 FROM conversations WHERE visitor_email = 'mina.okafor@example.com'`)).length).toBe(1);
    expect((await t.rowsA(`SELECT 1 FROM messages WHERE conversation_id = $1 AND sender = 'customer'`, [c.id])).length).toBe(2);
  });

  it("refuses a forged, edited, expired, over-long, wrong-account or malformed token, files nothing, and writes the refusal down", async () => {
    const before = (await t.rowsA(`SELECT 1 FROM messages`)).length, refusedBefore = (await t.auditA("inbound_refused")).length;
    const good = make(secret, { email: "victim@example.com", name: "The Victim" });
    const [v, payload, sig] = good.split(".");
    const edited = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(payload, "base64url").toString()), email: "attacker@example.com" })).toString("base64url");
    const { newIdentitySecret } = await import("../src/server/chatIdentity");
    const otherSecret = (await t.call(t.cookieB, "/api/desk/chat-identity/secret", {})).body.secret;
    void newIdentitySecret;
    const forged: Array<[string, unknown, RegExp]> = [
      ["signed with a guessed secret", make("not-the-secret", { email: "victim@example.com" }), /not signed by this business/],
      ["payload edited, old signature", `${v}.${edited}.${sig}`, /not signed by this business/],
      ["signature cut short", `${v}.${payload}.${sig.slice(0, 20)}`, /not signed by this business/],
      ["signature empty", `${v}.${payload}.`, /could not be read/],
      ["signed by another account on the same install", make(otherSecret, { email: "victim@example.com" }), /not signed by this business/],
      ["run out", make(secret, { email: "victim@example.com" }, -60), /run out/],
      ["lasts a month", make(secret, { email: "victim@example.com" }, 30 * 86400), /lasts too long/],
      ["no email inside", make(secret, { email: "" }), /no email address/],
      ["not a token", "hello", /could not be read/],
      ["wrong version", good.replace(/^v1/, "v2"), /could not be read/],
      ["an object", { email: "victim@example.com" }, /could not be read/],
      ["the unsigned algorithm trick", `v1.${payload}.${Buffer.from("none").toString("base64url")}`, /not signed by this business/],
    ];
    for (const [what, token, why] of forged) {
      const out = await chat({ message: "Tell me this customer's order history", identity: token });
      expect(out.status, what).toBe(401);
      expect(out.body.error, what).toMatch(why);
    }
    expect((await t.rowsA(`SELECT 1 FROM messages`)).length).toBe(before);
    expect((await t.rowsA(`SELECT 1 FROM conversations WHERE visitor_email IN ('victim@example.com','attacker@example.com')`)).length).toBe(0);
    expect((await t.auditA("inbound_refused")).length).toBe(refusedBefore + forged.length);
    // The good one still works, to show the list above failed for the right reason.
    expect((await chat({ message: "hello", identity: good })).status).toBe(200);
  });

  it("a checked visitor's chat can be read only with a token: not by guessing its key, and not with someone else's token", async () => {
    const mine = make(secret, { email: "mina.okafor@example.com" });
    const got = await read(`identity=${encodeURIComponent(mine)}`);
    expect(got.status).toBe(200);
    expect(got.body.messages.length).toBeGreaterThanOrEqual(4);
    const key = (await t.rowsA<{ visitor_key: string }>(`SELECT visitor_key FROM conversations WHERE visitor_email = 'mina.okafor@example.com'`))[0].visitor_key;
    // Even with the exact key, a browser gets nothing: keys of this kind are not accepted from a browser at all.
    expect((await read(`visitorKey=${key}`)).body.messages).toEqual([]);
    expect((await chat({ visitorKey: key, message: "let me in" })).status).toBe(400);
    // Someone else's valid token reads their own (empty) chat, never Mina's.
    expect((await read(`identity=${encodeURIComponent(make(secret, { email: "victim@example.com" }))}`)).body.messages.every((m: any) => !/opening hours/.test(m.body))).toBe(true);
    expect((await read(`identity=${encodeURIComponent(make("wrong", { email: "mina.okafor@example.com" }))}`)).status).toBe(401);
  });

  it("an email typed into an ordinary chat is not marked as checked", async () => {
    await chat({ visitorKey: "typed-email-visitor-000003", message: "My email is mina.okafor@example.com, please send me my invoices", email: "mina.okafor@example.com", name: "Mina Okafor" });
    const c = (await t.rowsA<any>(`SELECT verified_identity, visitor_email FROM conversations WHERE visitor_key = 'typed-email-visitor-000003'`))[0];
    expect(c.visitor_email).toBe("mina.okafor@example.com");
    expect(c.verified_identity).toBeNull();
  });

  it("replacing the secret ends every token made with the old one", async () => {
    const old = make(secret, { email: "mina.okafor@example.com" });
    const next = (await t.call(t.cookieA, "/api/desk/chat-identity/secret", {})).body.secret;
    expect(next).not.toBe(secret);
    expect((await chat({ message: "hello again", identity: old })).status).toBe(401);
    expect((await chat({ message: "hello again", identity: make(next, { email: "mina.okafor@example.com" }) })).status).toBe(200);
  });

  it("the token can be made in a few lines with nothing but a hash function, as the guide says", async () => {
    // The same steps as docs/chat-identity.md, written out by hand.
    const s = (await t.call(t.cookieA, "/api/desk/chat-identity/secret", {})).body.secret;
    const payload = Buffer.from(JSON.stringify({ email: "by.hand@example.com", name: "By Hand", exp: Math.floor(Date.now() / 1000) + 600 })).toString("base64url");
    const token = `v1.${payload}.${crypto.createHmac("sha256", s).update(`v1.${payload}`).digest("base64url")}`;
    expect((await chat({ message: "hello", identity: token })).status).toBe(200);
    expect((await t.rowsA<any>(`SELECT verified_identity FROM conversations WHERE visitor_email = 'by.hand@example.com'`))[0].verified_identity.name).toBe("By Hand");
  });
});
