import { afterAll, beforeAll, describe, expect, it } from "vitest";
import crypto from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { boot, type Booted } from "./helper";

let t: Booted;
let provider: http.Server, providerBase = "";
const providerGot: Array<{ path: string; auth: string; body: any }> = [];
let providerAnswer: { status: number; body: unknown } = { status: 200, body: {} };
beforeAll(async () => {
  t = await boot();
  // One fake provider for every channel: it records what it was sent and answers as told.
  provider = http.createServer((req, res) => { let raw = ""; req.on("data", (c) => { raw += c; }); req.on("end", () => {
    const type = String(req.headers["content-type"] ?? "");
    providerGot.push({ path: req.url ?? "", auth: String(req.headers.authorization ?? ""), body: type.includes("json") ? JSON.parse(raw || "{}") : Object.fromEntries(new URLSearchParams(raw)) });
    res.statusCode = providerAnswer.status; res.setHeader("content-type", "application/json"); res.end(JSON.stringify(providerAnswer.body));
  }); });
  await new Promise<void>((r) => provider.listen(0, "127.0.0.1", () => r()));
  providerBase = `http://127.0.0.1:${(provider.address() as AddressInfo).port}`;
});
afterAll(async () => { for (const k of ["INBOX_LIVE_SEND", "TWILIO_ACCOUNT_SID", "TWILIO_API_BASE", "WHATSAPP_APP_SECRET", "WHATSAPP_VERIFY_TOKEN", "WHATSAPP_TOKEN", "WHATSAPP_PHONE_ID", "WHATSAPP_API_BASE"]) delete process.env[k]; await new Promise((r) => provider.close(() => r(null))); await t.stop(); });

const post = (path: string, body: unknown, cookie = t.cookieA) => t.call(cookie, path, body).then((r) => r.body);
const conv = async (channel: string, key: string) => (await t.rowsA(`SELECT * FROM conversations WHERE channel = $1 AND visitor_key = $2`, [channel, key]))[0];
const read = async (id: number) => (await t.call(t.cookieA, `/api/desk/conversations/${id}`)).body;

describe("the channel plug-in shape (task 97): a made-up channel built on it", () => {
  const SECRET = "chirp-shared-secret";
  const sent: Array<{ to: string; from: string; body: string }> = [];
  let live = false;
  const sign = (raw: string) => crypto.createHmac("sha256", SECRET).update(raw).digest("hex");
  const chirpIn = async (body: Record<string, unknown>, signature?: string | false) => {
    const raw = JSON.stringify(body);
    const res = await fetch(`${t.base}/api/inbound/channel/chirp`, { method: "POST", headers: { "content-type": "application/json", ...(signature === false ? {} : { "x-chirp-signature": signature ?? sign(raw) }) }, body: raw });
    return { status: res.status, text: await res.text() };
  };
  beforeAll(async () => {
    const { registerChannel } = await import("../src/server/channels");
    // The whole plug-in: check, read, send, answer. About twenty lines.
    registerChannel({
      name: "chirp", label: "Chirp", addressKind: "handle",
      configured: () => live,
      verify: (req) => { const given = String(req.headers["x-chirp-signature"] ?? ""); const want = sign(req.rawBody.toString()); return given.length === want.length && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(want)) ? { ok: true } : { ok: false, reason: "bad signature" }; },
      parse: (req) => ({ messages: req.body.text ? [{ line: String(req.body.to), from: String(req.body.from), body: String(req.body.text), id: req.body.id, name: req.body.name }] : [], statuses: req.body.receipt ? [{ providerId: String(req.body.receipt), status: req.body.state, line: String(req.body.to) }] : [] }),
      send: async (m) => { sent.push({ to: m.to, from: m.from, body: m.body }); return { ok: true, id: `chirp-${sent.length}` }; },
      answer: { type: "application/json", body: '{"ok":true}' },
    });
    expect((await post("/api/desk/channels/chirp/line", { line: "@HarborBikes" })).ok).toBe(true);
  });
  afterAll(async () => { (await import("../src/server/channels")).unregisterChannel("chirp"); });

  it("a signed message lands as a conversation on that channel with a draft, and the provider is answered, never the customer", async () => {
    const r = await chirpIn({ to: "@harborbikes", from: "@Rider_Jo", name: "Jo Rider", text: "Can I return an unused item?", id: "c-1" });
    expect(r).toEqual({ status: 200, text: '{"ok":true}' });
    const c = await conv("chirp", "@rider_jo");
    expect(c).toMatchObject({ channel: "chirp", visitor_name: "Jo Rider" });
    expect((await t.waitingDraft(c.id)).body).toContain("30 days");
    expect(sent).toEqual([]);
    expect((await t.rowsA(`SELECT 1 FROM outbox`)).length).toBe(0);
    expect(((await t.call(t.cookieA, "/api/desk/conversations?q=Jo%20Rider")).body.conversations as Array<any>)[0].channel).toBe("chirp");
  });

  it("refuses a request it cannot check, takes the same message once, and drops a message to a line no account owns", async () => {
    const before = (await t.rowsA(`SELECT count(*)::int n FROM messages`))[0].n;
    expect((await chirpIn({ to: "@harborbikes", from: "@mallory", text: "let me in" }, false)).status).toBe(403);
    expect((await chirpIn({ to: "@harborbikes", from: "@mallory", text: "let me in" }, "0".repeat(64))).status).toBe(403);
    await chirpIn({ to: "@harborbikes", from: "@rider_jo", text: "Can I return an unused item?", id: "c-1" });
    await chirpIn({ to: "@someone_else", from: "@lost", text: "wrong shop", id: "c-2" });
    expect((await t.rowsA(`SELECT count(*)::int n FROM messages`))[0].n).toBe(before);
    expect((await fetch(`${t.base}/api/inbound/channel/nope`, { method: "POST" })).status).toBe(404);
    expect((await fetch(`${t.base}/api/inbound/channel/chirp`)).status).toBe(403);
  });

  it("nothing goes without a yes; an approved reply goes to the catcher by default, and through the plug-in only when live sending is on", async () => {
    const c = await conv("chirp", "@rider_jo");
    const d = await t.waitingDraft(c.id);
    expect(await post(`/api/desk/drafts/${d.id}/send`, {})).toMatchObject({ sent: true, carrier: "catcher" });
    expect(sent).toEqual([]);
    expect((await t.rowsA(`SELECT channel, recipient FROM outbox ORDER BY id DESC LIMIT 1`))[0]).toEqual({ channel: "chirp", recipient: "@rider_jo" });
    await chirpIn({ to: "@harborbikes", from: "@rider_jo", text: "And how long is the frame warranty?", id: "c-3" });
    live = true; process.env.INBOX_LIVE_SEND = "yes";
    try {
      const out = await post(`/api/desk/conversations/${c.id}/reply`, { body: "Five years on frames." });
      expect(out).toMatchObject({ sent: true, carrier: "chirp" });
      expect(sent).toEqual([{ to: "@rider_jo", from: "@harborbikes", body: "Five years on frames." }]);
    } finally { live = false; delete process.env.INBOX_LIVE_SEND; }
  });

  it("send-once holds on a plug-in channel: four presses at once send one message", async () => {
    await chirpIn({ to: "@harborbikes", from: "@four_clicks", text: "Do you ship parts?", id: "c-4" });
    const c = await conv("chirp", "@four_clicks"), d = await t.waitingDraft(c.id);
    const outs = await Promise.all([1, 2, 3, 4].map(() => post(`/api/desk/drafts/${d.id}/send`, {})));
    expect(outs.filter((o) => o.sent).length).toBe(1);
    expect((await t.rowsA(`SELECT count(*)::int n FROM outbox WHERE recipient = '@four_clicks'`))[0].n).toBe(1);
  });

  it("opt-out, opt back in and the record of agreement work on a plug-in channel without the plug-in doing anything", async () => {
    await chirpIn({ to: "@harborbikes", from: "@quiet_one", text: "Do you ship parts?", id: "c-5" });
    const c = await conv("chirp", "@quiet_one");
    expect((await t.rowsA(`SELECT how FROM consents WHERE channel = 'chirp' AND address = '@quiet_one'`))[0].how).toBe("They wrote to us first on this channel");
    await chirpIn({ to: "@harborbikes", from: "@quiet_one", text: "please stop messaging me", id: "c-6" });
    const refused = await post(`/api/desk/conversations/${c.id}/reply`, { body: "Yes we do." });
    expect(refused.sent).toBe(false); expect(refused.refused).toMatch(/asked not to be contacted/);
    await chirpIn({ to: "@harborbikes", from: "@quiet_one", text: "START", id: "c-7" });
    expect((await post(`/api/desk/conversations/${c.id}/reply`, { body: "Yes we do." })).sent).toBe(true);
    // The door refuses a handle with no record of agreement.
    const { sendToCustomer } = await import("../src/server/sendDoor");
    const d = (await t.rowsA(`SELECT id, body, in_reply_to FROM drafts WHERE conversation_id = $1 ORDER BY id DESC LIMIT 1`, [c.id]))[0];
    const out = await sendToCustomer({ account: { id: t.accountA, name: "Harbor Bikes", text_line: "@harborbikes" }, approval: { by: "pressed", userId: t.userA, draftId: d.id }, channel: "chirp", to: "@never_wrote", body: d.body, conversationId: c.id, inReplyTo: d.in_reply_to });
    expect(out.refused).toBe("Nothing was sent: there is no record that this person agreed to be contacted on Chirp.");
  });

  it("a stop on a plug-in channel outlives the erasure of the person, until they ask to be contacted again", async () => {
    await chirpIn({ to: "@harborbikes", from: "@gone_one", text: "Do you ship parts?", id: "c-20" });
    await chirpIn({ to: "@harborbikes", from: "@gone_one", text: "STOP", id: "c-21" });
    const customer = (await t.rowsA<{ id: number }>(`INSERT INTO customers (account_id, name) VALUES ($1, 'Gone One') RETURNING id`, [t.accountA]))[0].id;
    await t.rowsA(`UPDATE conversations SET customer_id = $1 WHERE channel = 'chirp' AND visitor_key = '@gone_one'`, [customer]);
    expect(await post(`/api/desk/customers/${customer}/erase`, { confirm: "delete" })).toMatchObject({ ok: true });
    await chirpIn({ to: "@harborbikes", from: "@gone_one", text: "Are you open on Sunday?", id: "c-22" });
    const c = await conv("chirp", "@gone_one");
    expect((await post(`/api/desk/conversations/${c.id}/reply`, { body: "We are closed on Sunday." })).refused).toMatch(/asked not to be contacted/);
    await chirpIn({ to: "@harborbikes", from: "@gone_one", text: "START", id: "c-23" });
    expect((await post(`/api/desk/conversations/${c.id}/reply`, { body: "We are closed on Sunday." })).sent).toBe(true);
  });

  it("a plug-in cannot take the names of the built-in channels, and the wall holds: the other account sees none of it", async () => {
    const { registerChannel, channelByName } = await import("../src/server/channels");
    for (const name of ["web", "email", "Bad Name", "x"]) expect(() => registerChannel({ ...channelByName("chirp")!, name }), name).toThrow();
    expect((await t.rowsB(`SELECT 1 FROM conversations WHERE channel = 'chirp'`)).length).toBe(0);
    expect((await post("/api/desk/channels/chirp/line", { line: "@harborbikes" }, t.cookieB)).why).toMatch(/already uses that line/);
    const list = (await t.call(t.cookieA, "/api/desk/channels")).body.channels as Array<any>;
    expect(list.find((x) => x.name === "chirp")).toMatchObject({ label: "Chirp", line: "@harborbikes", address: "/api/inbound/channel/chirp" });
  });
});

describe("the text carrier on the plug-in shape (task 98)", () => {
  it("the new address and the old one both take a signed text; an unsigned one is refused at both", async () => {
    const { textSignature } = await import("../src/server/channels");
    const send = async (path: string, params: Record<string, string>, sign = true) => { const url = `${t.base}${path}`; return (await fetch(url, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", ...(sign ? { "x-twilio-signature": textSignature(url, params, "test-text-token") } : {}) }, body: new URLSearchParams(params).toString() })); };
    const p = (from: string, sid: string) => ({ From: from, To: t.DEMO.a.textLine, Body: "Do you ship parts?", MessageSid: sid });
    expect((await send("/api/inbound/channel/text", p("+12025550170", "SMa1"))).status).toBe(200);
    expect((await send("/api/inbound/channel/text", p("+12025550171", "SMa2"))).status).toBe(200);
    expect((await send("/api/inbound/channel/text", p("+12025550172", "SMa3"), false)).status).toBe(403);
    expect((await send("/api/inbound/channel/text", p("+12025550172", "SMa4"), false)).status).toBe(403);
    expect((await conv("text", "+12025550170")).id).toBeGreaterThan(0); expect((await conv("text", "+12025550171")).id).toBeGreaterThan(0);
    expect(await conv("text", "+12025550172")).toBeUndefined();
  });

  it("with live sending on, an approved text goes to the carrier once, from the account's line, asking for delivery reports", async () => {
    process.env.TWILIO_ACCOUNT_SID = "ACmadeup"; process.env.TWILIO_API_BASE = providerBase; process.env.INBOX_LIVE_SEND = "yes";
    providerGot.length = 0; providerAnswer = { status: 201, body: { sid: "SMout1" } };
    try {
      const c = await conv("text", "+12025550170");
      const out = await post(`/api/desk/conversations/${c.id}/reply`, { body: "Yes, parts ship the same day." });
      expect(out).toMatchObject({ sent: true, carrier: "twilio", id: "SMout1" });
      expect(providerGot.length).toBe(1);
      expect(providerGot[0].path).toBe("/2010-04-01/Accounts/ACmadeup/Messages.json");
      expect(providerGot[0].body).toMatchObject({ To: "+12025550170", From: "+12025550100", Body: "Yes, parts ship the same day.", StatusCallback: `${t.base}/api/inbound/channel/text` });
      expect(providerGot[0].auth).toBe(`Basic ${Buffer.from("ACmadeup:test-text-token").toString("base64")}`);
      providerAnswer = { status: 400, body: { message: "The number is not a mobile number" } };
      const c2 = await conv("text", "+12025550171");
      const bad = await post(`/api/desk/conversations/${c2.id}/reply`, { body: "Yes." });
      expect(bad.sent).toBe(false); expect(bad.refused).toMatch(/The number is not a mobile number/);
    } finally { delete process.env.INBOX_LIVE_SEND; }
  });
});

describe("delivery status (task 100)", () => {
  const status = async (params: Record<string, string>) => { const { textSignature } = await import("../src/server/channels"); const url = `${t.base}/api/inbound/channel/text`; return (await fetch(url, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", "x-twilio-signature": textSignature(url, params, "test-text-token") }, body: new URLSearchParams(params).toString() })).status; };
  const last = async (id: number) => ((await read(id)).messages as Array<any>).filter((m) => m.sender === "person").at(-1);

  it("a sent message starts as sent, and the carrier's reports move it to delivered and read, never backwards", async () => {
    const c = await conv("text", "+12025550170");
    expect((await last(c.id)).delivery).toBe("sent");
    const u = (s: string) => status({ MessageSid: "SMout1", MessageStatus: s, From: "+12025550100", To: "+12025550170" });
    expect(await u("delivered")).toBe(200);
    expect((await last(c.id)).delivery).toBe("delivered");
    await u("sent"); await u("queued");
    expect((await last(c.id)).delivery).toBe("delivered");
    await u("read");
    expect((await last(c.id)).delivery).toBe("read");
    await u("delivered"); await u("failed");
    expect((await last(c.id)).delivery).toBe("read");
    expect((await t.rowsA(`SELECT detail->>'status' AS s FROM audit WHERE conversation_id = $1 AND action = 'delivery_update' ORDER BY id`, [c.id])).map((r) => r.s)).toEqual(["delivered", "read"]);
  });

  it("a failed delivery is shown with the carrier's reason, flags the ticket and alerts staff", async () => {
    process.env.INBOX_LIVE_SEND = "yes"; providerAnswer = { status: 201, body: { sid: "SMout2" } };
    await t.textIn({ From: "+12025550173", Body: "Do you ship parts?" });
    const c = await conv("text", "+12025550173");
    try { expect((await post(`/api/desk/conversations/${c.id}/reply`, { body: "Yes we do." })).sent).toBe(true); } finally { delete process.env.INBOX_LIVE_SEND; }
    await status({ MessageSid: "SMout2", MessageStatus: "undelivered", ErrorCode: "30003", From: "+12025550100", To: "+12025550173" });
    expect(await last(c.id)).toMatchObject({ delivery: "failed", delivery_note: "carrier error 30003" });
    expect((await t.rowsA(`SELECT needs_person FROM conversations WHERE id = $1`, [c.id]))[0].needs_person).toBe(true);
    expect((await t.rowsA(`SELECT body FROM alerts WHERE conversation_id = $1 AND kind = 'not_delivered'`, [c.id]))[0].body).toBe("A Text message was not delivered: carrier error 30003.");
    await status({ MessageSid: "SMout2", MessageStatus: "delivered", From: "+12025550100", To: "+12025550173" });
    expect((await last(c.id)).delivery).toBe("failed");
  });

  it("a report for a message we do not know, or with a bad signature, changes nothing", async () => {
    expect(await status({ MessageSid: "SMnever", MessageStatus: "delivered", From: "+12025550100", To: "+12025550170" })).toBe(200);
    const res = await fetch(`${t.base}/api/inbound/channel/text`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", "x-twilio-signature": "bm9wZQ==" }, body: new URLSearchParams({ MessageSid: "SMout1", MessageStatus: "failed" }).toString() });
    expect(res.status).toBe(403);
    // A report that names another account's line cannot touch this account's message.
    await status({ MessageSid: "SMout1", MessageStatus: "failed", From: t.DEMO.b.textLine, To: "+12025550170" });
    expect((await last((await conv("text", "+12025550170")).id)).delivery).toBe("read");
  });

  it("an email or a web chat reply has no carrier report to wait for", async () => {
    const id = (await t.mailIn({ from: "deliv@example.com", text: "Do you ship parts?" })).body.conversationId;
    await post(`/api/desk/conversations/${id}/reply`, { body: "Yes." });
    expect((await last(id)).delivery).toBe("sent");
    await t.pub("/api/public/chat", { key: "demo-harbor-bikes", visitorKey: "visitor-deliv-0001", message: "Do you rent kayaks?" });
    const web = (await t.rowsA(`SELECT id FROM conversations WHERE visitor_key = 'visitor-deliv-0001'`))[0].id;
    await post(`/api/desk/conversations/${web}/reply`, { body: "No, sorry." });
    expect((await last(web)).delivery).toBeNull();
  });
});

describe("pictures in texts (task 101)", () => {
  it("a picture from the carrier's own host is linked on the message; anything else is left off and said so; nothing is fetched", async () => {
    const realFetch = globalThis.fetch; const outside: string[] = [];
    globalThis.fetch = (async (input: any, init?: any) => { const url = String(input?.url ?? input); if (!url.startsWith(t.base)) outside.push(url); return realFetch(input, init); }) as typeof fetch;
    try {
      const { textSignature } = await import("../src/server/channels");
      const url = `${t.base}/api/inbound/channel/text`;
      const params = { From: "+12025550174", To: t.DEMO.a.textLine, Body: "My bent wheel", MessageSid: "SMpic1", NumMedia: "4",
        MediaUrl0: "https://api.twilio.com/2010-04-01/Accounts/ACmadeup/Messages/MM1/Media/ME1", MediaContentType0: "image/jpeg",
        MediaUrl1: "https://evil.example/tracker.jpg", MediaContentType1: "image/jpeg",
        MediaUrl2: "https://api.twilio.com/2010-04-01/Accounts/ACmadeup/Messages/MM1/Media/ME2", MediaContentType2: "application/pdf",
        MediaUrl3: "http://api.twilio.com/insecure.jpg", MediaContentType3: "image/png" };
      await realFetch(url, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", "x-twilio-signature": textSignature(url, params, "test-text-token") }, body: new URLSearchParams(params).toString() });
      const m = (await read((await conv("text", "+12025550174")).id)).messages[0];
      expect(m.media).toEqual([{ url: "https://api.twilio.com/2010-04-01/Accounts/ACmadeup/Messages/MM1/Media/ME1", type: "image/jpeg" }]);
      expect(m.note).toBe("3 attachments were not kept (only pictures from the carrier are linked).");
      expect(outside).toEqual([]);
    } finally { globalThis.fetch = realFetch; }
  });

  it("a picture with no words still lands as a message", async () => {
    const { textChannel } = await import("../src/server/channels");
    const out = textChannel.parse({ url: "", method: "POST", headers: {}, rawBody: Buffer.from(""), query: {}, body: { From: "+12025550175", To: t.DEMO.a.textLine, Body: "", NumMedia: "1", MediaUrl0: "https://api.twilio.com/x", MediaContentType0: "image/png" } });
    expect(out.messages[0]).toMatchObject({ body: "(a picture, no words)", media: [{ url: "https://api.twilio.com/x", type: "image/png" }] });
  });

  const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
  it("a reply can carry up to three small pictures; the carrier is given a signed link to each that really serves the picture", async () => {
    process.env.INBOX_LIVE_SEND = "yes"; providerGot.length = 0; providerAnswer = { status: 201, body: { sid: "SMpicout" } };
    const c = await conv("text", "+12025550174");
    try {
      const out = await post(`/api/desk/conversations/${c.id}/reply`, { body: "Here is the part you need.", files: [{ name: "part.png", mime: "image/png", contentBase64: PNG.toString("base64") }] });
      expect(out.sent).toBe(true);
    } finally { delete process.env.INBOX_LIVE_SEND; }
    const link = providerGot[0].body.MediaUrl as string;
    expect(link).toMatch(new RegExp(`^${t.base}/api/public/media/[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+$`));
    const res = await fetch(link);
    expect(res.status).toBe(200); expect(res.headers.get("content-type")).toBe("image/png");
    expect(Buffer.from(await res.arrayBuffer()).equals(PNG)).toBe(true);
    expect(((await read(c.id)).messages as Array<any>).at(-1).files.map((f: any) => f.filename)).toEqual(["part.png"]);
  });

  it("the picture link cannot be made up, changed to another file, or used after it runs out", async () => {
    const { signToken } = await import("../src/server/secrets");
    const id = (await t.rowsA(`SELECT id FROM attachments WHERE filename = 'part.png'`))[0].id;
    const status = async (token: string) => (await fetch(`${t.base}/api/public/media/${token}`)).status;
    expect(await status(signToken("media", t.accountA, `${id}:${Date.now() - 1000}`))).toBe(404);
    expect(await status(signToken("media", t.accountB, `${id}:${Date.now() + 60_000}`))).toBe(404);
    expect(await status(signToken("unsubscribe", t.accountA, `${id}:${Date.now() + 60_000}`))).toBe(404);
    const real = signToken("media", t.accountA, `${id}:${Date.now() + 60_000}`);
    expect(await status(real)).toBe(200);
    expect(await status(`${Buffer.from(JSON.stringify([t.accountA, `${id + 1}:${Date.now() + 60_000}`])).toString("base64url")}.${real.split(".")[1]}`)).toBe(404);
    expect(await status("garbage")).toBe(404);
    // A file a customer sent by email is never served from this address, even with a good signature.
    const mail = await t.mailIn({ from: "picguard@example.com", text: "see file", attachments: [{ filename: "private.png", mime: "image/png", content: PNG.toString("base64") }] });
    const theirs = (await t.rowsA(`SELECT id FROM attachments WHERE conversation_id = $1`, [mail.body.conversationId]))[0].id;
    expect(await status(signToken("media", t.accountA, `${theirs}:${Date.now() + 60_000}`))).toBe(404);
  });

  it("refuses more than three pictures, a picture that is too large, and anything that is not a picture", async () => {
    const c = await conv("text", "+12025550174");
    await t.textIn({ From: "+12025550174", Body: "Thanks!" });
    const pic = (name: string, bytes = PNG, mime = "image/png") => ({ name, mime, contentBase64: bytes.toString("base64") });
    expect((await post(`/api/desk/conversations/${c.id}/reply`, { body: "Four.", files: [pic("a.png"), pic("b.png"), pic("c.png"), pic("d.png")] })).refused).toMatch(/at most 3 pictures/);
    expect((await post(`/api/desk/conversations/${c.id}/reply`, { body: "Big.", files: [pic("big.png", Buffer.alloc(1_000_001, 1))] })).refused).toMatch(/big\.png cannot go with this message/);
    expect((await post(`/api/desk/conversations/${c.id}/reply`, { body: "Doc.", files: [pic("doc.pdf", Buffer.from("%PDF"), "application/pdf")] })).refused).toMatch(/Only JPEG, PNG or GIF/);
    expect((await post(`/api/desk/conversations/${c.id}/reply`, { body: "Three.", files: [pic("a.png"), pic("b.png"), pic("c.png")] })).sent).toBe(true);
  });
});

describe("one more messaging channel on the plug-in shape: WhatsApp, against a fake provider (task 99)", () => {
  const APP_SECRET = "made-up-app-secret";
  const waIn = async (value: Record<string, unknown>, sign: boolean | string = true) => {
    const raw = JSON.stringify({ object: "whatsapp_business_account", entry: [{ id: "1", changes: [{ field: "messages", value: { messaging_product: "whatsapp", metadata: { display_phone_number: "12025550110", phone_number_id: "PN1" }, ...value } }] }] });
    const sig = sign === true ? `sha256=${crypto.createHmac("sha256", APP_SECRET).update(raw).digest("hex")}` : sign;
    const res = await fetch(`${t.base}/api/inbound/channel/whatsapp`, { method: "POST", headers: { "content-type": "application/json", ...(sig ? { "x-hub-signature-256": sig } : {}) }, body: raw });
    return res.status;
  };
  const msg = (from: string, body: string, id: string) => ({ contacts: [{ wa_id: from, profile: { name: "Sana Malik" } }], messages: [{ from, id, type: "text", text: { body } }] });
  beforeAll(async () => {
    Object.assign(process.env, { WHATSAPP_APP_SECRET: APP_SECRET, WHATSAPP_VERIFY_TOKEN: "made-up-verify", WHATSAPP_TOKEN: "made-up-token", WHATSAPP_PHONE_ID: "PN1", WHATSAPP_API_BASE: providerBase });
    expect((await post("/api/desk/channels/whatsapp/line", { line: "+1 202 555 0110" })).ok).toBe(true);
  });

  it("answers the provider's address check only with the right token", async () => {
    const ok = await fetch(`${t.base}/api/inbound/channel/whatsapp?hub.mode=subscribe&hub.verify_token=made-up-verify&hub.challenge=4242`);
    expect(ok.status).toBe(200); expect(await ok.text()).toBe("4242");
    expect((await fetch(`${t.base}/api/inbound/channel/whatsapp?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=4242`)).status).toBe(403);
  });

  it("a signed message lands as a WhatsApp conversation with the sender's name and a draft; an unsigned or badly signed one is refused", async () => {
    expect(await waIn(msg("12025550176", "How long is the frame warranty?", "wamid.1"))).toBe(200);
    const c = await conv("whatsapp", "+12025550176");
    expect(c).toMatchObject({ channel: "whatsapp", visitor_name: "Sana Malik", visitor_phone: "+12025550176" });
    expect((await t.waitingDraft(c.id)).body).toContain("five year warranty");
    expect(await waIn(msg("12025550177", "hello", "wamid.2"), false)).toBe(403);
    expect(await waIn(msg("12025550177", "hello", "wamid.3"), "sha256=" + "0".repeat(64))).toBe(403);
    expect(await conv("whatsapp", "+12025550177")).toBeUndefined();
    expect(await waIn(msg("12025550176", "How long is the frame warranty?", "wamid.1"))).toBe(200);
    expect((await t.rowsA(`SELECT count(*)::int n FROM messages WHERE conversation_id = $1`, [c.id]))[0].n).toBe(1);
  });

  it("an approved reply goes to the provider once, in the provider's shape, and its delivery reports come back onto the message", async () => {
    process.env.INBOX_LIVE_SEND = "yes"; providerGot.length = 0; providerAnswer = { status: 200, body: { messages: [{ id: "wamid.out1" }] } };
    const c = await conv("whatsapp", "+12025550176");
    try { expect(await post(`/api/desk/conversations/${c.id}/reply`, { body: "Frames carry a five year warranty." })).toMatchObject({ sent: true, carrier: "whatsapp", id: "wamid.out1" }); } finally { delete process.env.INBOX_LIVE_SEND; }
    expect(providerGot.length).toBe(1);
    expect(providerGot[0]).toMatchObject({ path: "/PN1/messages", auth: "Bearer made-up-token", body: { messaging_product: "whatsapp", to: "12025550176", type: "text", text: { body: "Frames carry a five year warranty." } } });
    expect(await waIn({ statuses: [{ id: "wamid.out1", status: "delivered", recipient_id: "12025550176" }] })).toBe(200);
    expect(await waIn({ statuses: [{ id: "wamid.out1", status: "read", recipient_id: "12025550176" }] })).toBe(200);
    expect(((await read(c.id)).messages as Array<any>).at(-1).delivery).toBe("read");
  });

  it("holds the provider's rule: no free reply more than 24 hours after the customer last wrote", async () => {
    const { sendToCustomer } = await import("../src/server/sendDoor");
    await waIn(msg("12025550178", "Do you ship parts?", "wamid.5"));
    const c = await conv("whatsapp", "+12025550178"), d = await t.waitingDraft(c.id);
    await t.rowsA(`UPDATE drafts SET approved_by = $2 WHERE id = $1`, [d.id, t.userA]);
    const order = { account: { id: t.accountA, name: "Harbor Bikes", text_line: "+12025550110" }, approval: { by: "pressed" as const, userId: t.userA, draftId: d.id }, channel: "whatsapp", to: "+12025550178", body: d.body, conversationId: c.id, inReplyTo: d.in_reply_to };
    const late = await sendToCustomer({ ...order, now: new Date(Date.now() + 24 * 3600_000 + 60_000) });
    expect(late.sent).toBe(false); expect(late.refused).toBe("Nothing was sent: WhatsApp only allows a reply within 24 hours of the customer's last message, and that time has passed.");
    expect((await sendToCustomer({ ...order, now: new Date(Date.now() + 23 * 3600_000) })).sent).toBe(true);
  });

  it("a stop word on WhatsApp stops texts to that number too, and each line's messages reach its own account only", async () => {
    await waIn(msg("12025550179", "Do you ship parts?", "wamid.6"));
    await waIn(msg("12025550179", "STOP", "wamid.7"));
    const { optedOut } = await import("../src/server/optOuts");
    expect((await optedOut(t.accountA)).hasLine("+12025550179")).toBe(true);
    expect((await post(`/api/desk/conversations/${(await conv("whatsapp", "+12025550179")).id}/reply`, { body: "Yes." })).sent).toBe(false);
    expect((await t.rowsB(`SELECT 1 FROM conversations WHERE channel = 'whatsapp'`)).length).toBe(0);
    // A kind of message we do not show (a voice note, say) still lands, as a line that says so.
    await waIn({ messages: [{ from: "12025550176", id: "wamid.8", type: "audio", audio: { id: "A1" } }] });
    expect(((await read((await conv("whatsapp", "+12025550176")).id)).messages as Array<any>).at(-1).body).toBe("(audio message, not shown here)");
  });
});
