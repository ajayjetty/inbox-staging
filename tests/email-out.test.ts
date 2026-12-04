import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import { boot, type Booted } from "./helper";

const require = createRequire(import.meta.url);
let t: Booted;
let leo = 0, cookieLeo = "";
type Caught = { to: string; cc?: string[]; body: string; subject?: string; headers?: Record<string, string>; attachments?: Array<{ filename: string; content: Buffer }> };
let calls: Caught[] = [];
const fake = { name: "fake", async send(m: any) { calls.push({ to: m.to, cc: m.cc, body: m.body, subject: m.subject, headers: m.headers, attachments: m.attachments }); return { ok: true, id: `fake-${calls.length}` }; } };
beforeAll(async () => {
  t = await boot();
  const { sys } = await import("../src/server/db");
  leo = (await sys((q) => q.query<{ id: number }>(`SELECT id FROM users WHERE email = $1`, [t.DEMO.a.second.email]))).rows[0].id;
  const res = await fetch(`${t.base}/api/login`, { method: "POST", headers: { "content-type": "application/json", "x-inbox": "1" }, body: JSON.stringify(t.DEMO.a.second) });
  cookieLeo = (res.headers.get("set-cookie") ?? "").split(";")[0];
  (await import("../src/server/carriers")).setCarrierForTests(fake);
});
afterAll(async () => { (await import("../src/server/carriers")).setCarrierForTests(null); await t.stop(); });

const post = (path: string, body: unknown, cookie = t.cookieA) => t.call(cookie, path, body).then((r) => r.body);
const b64 = (s: string | Uint8Array) => Buffer.from(s).toString("base64");
const mail = async (m: Record<string, unknown>) => (await t.mailIn(m)).body.conversationId as number;

describe("connect a mailbox by IMAP and SMTP (task 77), against local mail servers only", () => {
  let imap: any, smtp: any, imapPort = 0, smtpPort = 0;
  const delivered: Array<{ from: string; to: string[]; raw: string }> = [];
  const inbox = [
    "Subject: Brake pads\r\nFrom: Vera Holm <vera.holm@example.com>\r\nTo: desk@harborbikes.example\r\nMessage-ID: <m1@mail.example.com>\r\nContent-Type: text/plain\r\n\r\nCan I return an unused item?\r\n",
    "Subject: =?UTF-8?Q?Caf=C3=A9_stop?=\r\nFrom: Odd Larsen <odd.larsen@example.com>\r\nTo: desk@harborbikes.example\r\nCc: Mia Larsen <mia.larsen@example.com>\r\nMessage-ID: <m2@mail.example.com>\r\nMIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary=\"b1\"\r\n\r\n--b1\r\nContent-Type: text/html; charset=utf-8\r\n\r\n<p>How long is the <b>frame warranty</b>?</p><script>alert(1)</script>\r\n--b1\r\nContent-Type: text/plain; name=\"note.txt\"\r\nContent-Disposition: attachment; filename=\"note.txt\"\r\n\r\nserial 12345\r\n--b1--\r\n",
  ];
  beforeAll(async () => {
    process.env.INBOX_TEST_PLAIN_MAIL = "yes";
    const hoodiecrow = require("hoodiecrow-imap");
    imap = hoodiecrow({ plugins: ["ID", "UIDPLUS", "IDLE"], storage: { INBOX: { messages: inbox.map((raw) => ({ raw })) } } });
    await new Promise<void>((r) => imap.listen(0, "127.0.0.1", () => r()));
    imapPort = (imap.server ?? imap).address().port;
    const { SMTPServer } = require("smtp-server");
    smtp = new SMTPServer({ authOptional: false, disabledCommands: ["STARTTLS"], allowInsecureAuth: true,
      onAuth(auth: any, _s: any, cb: any) { auth.username === "testuser" && auth.password === "testpass" ? cb(null, { user: 1 }) : cb(new Error("bad login")); },
      onRcptTo(addr: any, _s: any, cb: any) { /^reject/.test(addr.address) ? cb(Object.assign(new Error("No such user here"), { responseCode: 550 })) : cb(); },
      onData(stream: any, session: any, cb: any) { let raw = ""; stream.on("data", (c: Buffer) => { raw += c.toString(); }); stream.on("end", () => { delivered.push({ from: session.envelope.mailFrom.address, to: session.envelope.rcptTo.map((r: any) => r.address), raw }); cb(); }); } });
    await new Promise<void>((r) => smtp.listen(0, "127.0.0.1", () => r()));
    smtpPort = (smtp.server.address() as AddressInfo).port;
  });
  afterAll(async () => { delete process.env.INBOX_TEST_PLAIN_MAIL; delete process.env.INBOX_LIVE_SEND; await new Promise((r) => smtp.close(() => r(null))); await new Promise((r) => imap.close(() => r(null))); });

  let boxId = 0;
  it("saves the mailbox with its password encrypted, and never shows the password again", async () => {
    const out = await post("/api/desk/mailboxes", { address: "desk@harborbikes.example", imapHost: "127.0.0.1", imapPort, imapSecure: false, smtpHost: "127.0.0.1", smtpPort, smtpSecure: false, username: "testuser", password: "testpass" });
    expect(out.ok).toBe(true); boxId = out.id;
    const stored = (await t.rowsA(`SELECT password_enc FROM mailboxes WHERE id = $1`, [boxId]))[0].password_enc as string;
    expect(stored).toMatch(/^v1\./); expect(stored).not.toContain("testpass");
    const shown = JSON.stringify((await t.call(t.cookieA, "/api/desk/mailboxes")).body);
    expect(shown).not.toContain("testpass"); expect(shown).not.toContain("password");
    expect((await t.call(t.cookieB, "/api/desk/mailboxes")).body.mailboxes).toEqual([]);
    expect((await post("/api/desk/mailboxes", { address: "nope", imapHost: "x", smtpHost: "y", password: "z" })).ok).toBe(false);
    const { encrypt, decrypt } = await import("../src/server/secrets");
    expect(decrypt(encrypt("round trip"))).toBe("round trip");
    expect(() => decrypt(encrypt("x").slice(0, -4) + "AAAA")).toThrow();
  });

  it("fetches new mail over IMAP and files each as a conversation with a draft: sender, copy, subject, cleaned HTML and file", async () => {
    (await import("../src/server/carriers")).setCarrierForTests(null);
    const out = await post(`/api/desk/mailboxes/${boxId}/check`, {});
    expect(out).toMatchObject({ ok: true, fetched: 2, filed: 2 });
    const a = (await t.rowsA(`SELECT * FROM conversations WHERE visitor_email = 'vera.holm@example.com'`))[0];
    expect(a).toMatchObject({ channel: "email", visitor_name: "Vera Holm", subject: "Brake pads" });
    expect((await t.waitingDraft(a.id)).body).toContain("30 days");
    const b = (await t.rowsA(`SELECT * FROM conversations WHERE visitor_email = 'odd.larsen@example.com'`))[0];
    expect(b.subject).toBe("Café stop");
    const m = (await t.call(t.cookieA, `/api/desk/conversations/${b.id}`)).body.messages[0];
    expect(m.cc).toEqual(["mia.larsen@example.com"]);
    expect(m.html_safe).toBe("<p>How long is the <b>frame warranty</b>?</p>");
    expect(m.files.map((f: any) => f.filename)).toEqual(["note.txt"]);
    expect((await t.rowsA(`SELECT 1 FROM outbox`)).length).toBe(0);
  });

  it("fetches each mail once: a second check finds nothing new, and a mail that arrives later is fetched alone", async () => {
    expect(await post(`/api/desk/mailboxes/${boxId}/check`, {})).toMatchObject({ ok: true, fetched: 0, filed: 0 });
    imap.appendMessage("INBOX", [], false, "Subject: Later\r\nFrom: late@example.com\r\nTo: desk@harborbikes.example\r\nMessage-ID: <m3@mail.example.com>\r\n\r\nDo you ship parts?\r\n");
    expect(await post(`/api/desk/mailboxes/${boxId}/check`, {})).toMatchObject({ ok: true, fetched: 1, filed: 1 });
    expect((await t.rowsA(`SELECT 1 FROM conversations WHERE visitor_email = 'late@example.com'`)).length).toBe(1);
  });

  it("with live sending off, an approved reply still goes to the catcher, not to the mail server", async () => {
    const a = (await t.rowsA(`SELECT id FROM conversations WHERE visitor_email = 'vera.holm@example.com'`))[0].id;
    const d = await t.waitingDraft(a);
    expect(await post(`/api/desk/drafts/${d.id}/send`, {})).toMatchObject({ sent: true, carrier: "catcher" });
    expect(delivered.length).toBe(0);
  });

  it("with live sending switched on by name, an approved reply goes out through the mailbox's own SMTP server, threaded to the customer's mail", async () => {
    process.env.INBOX_LIVE_SEND = "yes";
    const b = (await t.rowsA(`SELECT id FROM conversations WHERE visitor_email = 'odd.larsen@example.com'`))[0].id;
    const out = await post(`/api/desk/conversations/${b}/reply`, { body: "Frames carry a five year warranty.", files: [{ name: "warranty.txt", contentBase64: b64("Five years on frames.") }] });
    expect(out).toMatchObject({ sent: true, carrier: "smtp" });
    expect(delivered.length).toBe(1);
    const got = delivered[0];
    expect(got.from).toBe("desk@harborbikes.example");
    expect(got.to.sort()).toEqual(["mia.larsen@example.com", "odd.larsen@example.com"]);
    // The mail library encodes the accent in its own way; what matters is that it is a reply to that subject.
    expect(got.raw).toMatch(/^Subject: .*Re.*Caf/m);
    expect(got.raw).toMatch(/^In-Reply-To: <m2@mail\.example\.com>/m);
    expect(got.raw).toMatch(/^References: .*<m2@mail\.example\.com>/m);
    expect(got.raw).toMatch(/^List-Unsubscribe-Post: List-Unsubscribe=One-Click/m);
    expect(got.raw).toMatch(/^X-Inbox-Loop: 1/m);
    expect(got.raw).toContain("Frames carry a five year warranty.");
    expect(got.raw).toMatch(/filename="?warranty\.txt"?/);
    expect((await t.rowsA(`SELECT sender, body FROM messages WHERE conversation_id = $1 ORDER BY id DESC LIMIT 1`, [b]))[0]).toEqual({ sender: "person", body: "Frames carry a five year warranty." });
  });

  it("a refusal by the mail server is reported and nothing is marked as sent; a wrong password is reported on the mailbox", async () => {
    const id = await mail({ from: "reject-me@example.com", text: "Do you ship parts?" });
    const out = await post(`/api/desk/conversations/${id}/reply`, { body: "Yes we do." });
    expect(out.sent).toBe(false); expect(out.refused).toMatch(/refused/);
    expect((await t.rowsA(`SELECT 1 FROM messages WHERE conversation_id = $1 AND sender = 'person'`, [id])).length).toBe(0);
    // The server takes a copy but refuses the customer: that is not a reply to the customer, and the copy is not sent twice.
    const part = await mail({ from: "reject-two@example.com", cc: "friend@example.com", text: "Do you ship parts?" });
    const before = delivered.length;
    const half = await post(`/api/desk/conversations/${part}/reply`, { body: "Yes we do." });
    expect(half.sent).toBe(false); expect(half.refused).toMatch(/reject-two@example\.com/);
    await post(`/api/desk/conversations/${part}/reply`, { body: "Yes we do." });
    expect(delivered.slice(before).map((m) => m.to)).toEqual([["friend@example.com"]]);
    // The other way round it did reach the customer, and the person is told which copy did not go.
    const copy = await mail({ from: "fine@example.com", cc: "reject-copy@example.com", text: "Do you ship parts?" });
    expect(await post(`/api/desk/conversations/${copy}/reply`, { body: "Yes we do." })).toMatchObject({ sent: true, droppedCopies: ["reject-copy@example.com"] });
    delete process.env.INBOX_LIVE_SEND;
    await post("/api/desk/mailboxes", { address: "desk@harborbikes.example", imapHost: "127.0.0.1", imapPort, imapSecure: false, smtpHost: "127.0.0.1", smtpPort, smtpSecure: false, username: "testuser", password: "wrong" });
    const bad = await post(`/api/desk/mailboxes/${boxId}/check`, {});
    expect(bad.ok).toBe(false);
    expect(((await t.call(t.cookieA, "/api/desk/mailboxes")).body.mailboxes as Array<any>)[0].last_error).toBeTruthy();
    await t.rowsA(`UPDATE mailboxes SET active = false`);
    (await import("../src/server/carriers")).setCarrierForTests(fake);
  });

  it("only carriers.ts talks to a mail server for sending", async () => {
    const { readdirSync, readFileSync } = await import("node:fs");
    const users = readdirSync("src/server").filter((f) => /nodemailer|sendMail\(/.test(readFileSync(`src/server/${f}`, "utf8")));
    expect(users).toEqual(["carriers.ts"]);
  });
});

describe("signatures per person and per team (task 82)", () => {
  it("an email reply ends with the sender's own signature, which is part of the approved words", async () => {
    await post("/api/desk/signature", { body: "Maya Okoro\nHarbor Bikes workshop" });
    const id = await mail({ from: "sig1@example.com", text: "Can I return an unused item?" });
    calls = [];
    const d = await t.waitingDraft(id);
    await post(`/api/desk/drafts/${d.id}/send`, { body: "Yes, within 30 days." });
    expect(calls[0].body).toBe("Yes, within 30 days.\n\nMaya Okoro\nHarbor Bikes workshop");
    expect((await t.rowsA(`SELECT body FROM drafts WHERE id = $1`, [d.id]))[0].body).toBe(calls[0].body);
  });

  it("a person with no signature of their own uses their ticket's team signature; with neither, nothing is added", async () => {
    const team = (await post("/api/desk/teams", { name: "Signers", members: [leo] })).id;
    await post("/api/desk/signature", { teamId: team, body: "The Harbor Bikes team" });
    const withTeam = await mail({ from: "sig2@example.com", text: "Do you ship parts?" });
    await post(`/api/desk/conversations/${withTeam}/team`, { teamId: team });
    const noTeam = await mail({ from: "sig3@example.com", text: "Do you ship parts?" });
    calls = [];
    await post(`/api/desk/conversations/${withTeam}/reply`, { body: "Yes." }, cookieLeo);
    await post(`/api/desk/conversations/${noTeam}/reply`, { body: "Yes." }, cookieLeo);
    expect(calls.map((c) => c.body)).toEqual(["Yes.\n\nThe Harbor Bikes team", "Yes."]);
  });

  it("is not added twice, not added to a text or a web chat, and a person cannot set someone else's", async () => {
    const id = await mail({ from: "sig4@example.com", text: "Do you ship parts?" });
    calls = [];
    await post(`/api/desk/conversations/${id}/reply`, { body: "Yes.\n\nMaya Okoro\nHarbor Bikes workshop" });
    expect(calls[0].body).toBe("Yes.\n\nMaya Okoro\nHarbor Bikes workshop");
    await t.textIn({ From: "+12025550141", Body: "Do you ship parts?" });
    const text = (await t.rowsA(`SELECT id FROM conversations WHERE visitor_key = '+12025550141'`))[0].id;
    await post(`/api/desk/conversations/${text}/reply`, { body: "Yes." });
    expect(calls[1].body).toBe("Yes.");
    const { saveSignature } = await import("../src/server/desk");
    expect((await saveSignature({ userId: t.userA, accountId: t.accountA, name: "Maya", email: "", role: "owner", accountName: "", textLine: null }, "person", leo, "hijacked")).ok).toBe(false);
    await post("/api/desk/signature", { body: "" });
    expect((await t.call(t.cookieA, "/api/desk/signature")).body.signature).toBeNull();
  });
});

describe("bounces and complaints (task 83)", () => {
  it("reads a delivery failure report: a permanent failure names the address, a temporary one does not", async () => {
    const { bounceIn } = await import("../src/server/emailEvents");
    const dsn = "This is the mail system at host mail.example.com.\n\nFinal-Recipient: rfc822; gone@example.com\nAction: failed\nStatus: 5.1.1\nDiagnostic-Code: smtp; 550 5.1.1 The email account that you tried to reach does not exist";
    expect(bounceIn({ from: "Mail Delivery Subsystem <MAILER-DAEMON@mail.example.com>", text: dsn })).toEqual({ email: "gone@example.com", reason: "smtp; 550 5.1.1 The email account that you tried to reach does not exist" });
    expect(bounceIn({ from: "MAILER-DAEMON@mail.example.com", text: "Final-Recipient: rfc822; slow@example.com\nAction: delayed\nStatus: 4.4.1" })).toBeNull();
    expect(bounceIn({ from: "postmaster@mail.example.com", text: "Your message could not be delivered to <nobody@example.com>. The address does not exist." })).toBeNull(); // wording alone never blocks an address
    // Two people in one report: the one that is only late is not the one that is blocked.
    expect(bounceIn({ from: "MAILER-DAEMON@mail.example.com", text: "Final-Recipient: rfc822; slow@example.com\nAction: delayed\nStatus: 4.4.1\n\nFinal-Recipient: rfc822; gone@example.com\nAction: failed\nStatus: 5.1.1" })).toEqual({ email: "gone@example.com", reason: "status 5.1.1" });
    expect(bounceIn({ from: "postmaster@mail.example.com", text: "Welcome to your new mailbox." })).toBeNull();
    expect(bounceIn({ from: "customer@example.com", text: "Final-Recipient: rfc822; x@example.com\nStatus: 5.1.1" })).toBeNull();
  });

  it("a hard bounce marks the address, tells the team on the ticket, and blocks later sends until it is cleared", async () => {
    const id = await mail({ from: "typo@example.com", text: "Do you ship parts?" });
    await t.mailIn({ from: "MAILER-DAEMON@mail.example.com", subject: "Undelivered Mail Returned to Sender", text: "Final-Recipient: rfc822; typo@example.com\nAction: failed\nStatus: 5.1.1\nDiagnostic-Code: smtp; 550 user unknown" });
    const c = (await t.rowsA(`SELECT id, email_bounced, bounce_reason FROM customers WHERE email = 'typo@example.com'`))[0];
    expect(c).toMatchObject({ email_bounced: true, bounce_reason: "smtp; 550 user unknown" });
    expect((await t.rowsA(`SELECT body FROM messages WHERE conversation_id = $1 AND sender = 'system'`, [id]))[0].body).toMatch(/^Mail to typo@example\.com bounced/);
    expect((await t.rowsA(`SELECT 1 FROM conversations WHERE visitor_email LIKE 'mailer-daemon%'`)).length).toBe(0);
    calls = [];
    const out = await post(`/api/desk/conversations/${id}/reply`, { body: "Yes we do." });
    expect(out.sent).toBe(false); expect(out.refused).toMatch(/has bounced/); expect(calls).toEqual([]);
    expect((await post(`/api/desk/customers/${c.id}/clear-bounce`, {}, t.cookieB)).ok).toBe(false);
    expect((await post(`/api/desk/customers/${c.id}/clear-bounce`, {})).ok).toBe(true);
    expect((await post(`/api/desk/conversations/${id}/reply`, { body: "Yes we do." })).sent).toBe(true);
  });

  it("a signed report from a mail service records a bounce, treats a spam complaint as 'stop', ignores a temporary failure, and needs the signature", async () => {
    const { signBody } = await import("../src/server/emailAddress");
    const event = async (body: Record<string, unknown>, sign = true) => { const raw = JSON.stringify({ to: t.addressA, ...body }); const now = Date.now(); const res = await fetch(`${t.base}/api/inbound/email-event`, { method: "POST", headers: { "content-type": "application/json", "x-inbox-time": String(now), ...(sign ? { "x-inbox-signature": signBody(raw, now) } : {}) }, body: raw }); return { status: res.status, body: await res.json() as any }; };
    expect((await event({ type: "bounced", email: "ev1@example.com", reason: "mailbox full", permanent: false })).body.did).toMatch(/temporary/);
    expect((await event({ type: "bounced", email: "ev1@example.com", reason: "no such user" })).body.did).toBe("bounce recorded");
    expect((await event({ type: "complained", email: "ev2@example.com" })).body.did).toBe("opted out");
    expect((await event({ type: "bounced", email: "ev3@example.com" }, false)).status).toBe(403);
    expect((await t.rowsA(`SELECT email, email_bounced, opt_out_email FROM customers WHERE email IN ('ev1@example.com','ev2@example.com','ev3@example.com') ORDER BY email`))).toEqual([{ email: "ev1@example.com", email_bounced: true, opt_out_email: false }, { email: "ev2@example.com", email_bounced: false, opt_out_email: true }]);
  });
});

describe("one-click unsubscribe (task 84)", () => {
  it("every outgoing email carries the two headers the published sender rules ask for, with an https address of our own", async () => {
    const id = await mail({ from: "unsub1@example.com", text: "Do you ship parts?" });
    calls = [];
    await post(`/api/desk/conversations/${id}/reply`, { body: "Yes we do." });
    const h = calls[0].headers!;
    expect(h["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
    expect(h["List-Unsubscribe"]).toMatch(new RegExp(`^<${t.base.replace(/[.]/g, "\\.")}/api/public/unsubscribe\\?t=[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+>$`));
    expect(h["List-Unsubscribe"]).not.toContain("unsub1@example.com");
  });

  it("one POST to the link, with no page and no sign-in, opts that address out, and a later reply is refused", async () => {
    const id = (await t.rowsA(`SELECT id FROM conversations WHERE visitor_email = 'unsub1@example.com'`))[0].id;
    const link = calls[0].headers!["List-Unsubscribe"].slice(1, -1);
    const res = await fetch(link, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: "List-Unsubscribe=One-Click" });
    expect(res.status).toBe(200);
    expect((await t.rowsA(`SELECT opt_out_email FROM customers WHERE email = 'unsub1@example.com'`))[0].opt_out_email).toBe(true);
    expect((await t.rowsA(`SELECT 1 FROM audit WHERE action = 'unsubscribed'`)).length).toBe(1);
    await t.mailIn({ from: "unsub1@example.com", text: "One more question." });
    const out = await post(`/api/desk/conversations/${id}/reply`, { body: "Here is the answer." });
    expect(out.sent).toBe(false); expect(out.refused).toMatch(/asked not to be contacted/);
  });

  it("a person who opens the link sees a page with one button; a changed or made-up link opts nobody out", async () => {
    const link = calls[0].headers!["List-Unsubscribe"].slice(1, -1);
    const page = await fetch(link);
    expect(page.status).toBe(200); expect(await page.text()).toMatch(/<form method="post"/);
    const { signToken } = await import("../src/server/secrets");
    const real = signToken("unsubscribe", t.accountA, "victim@example.com");
    const [payload, sig] = real.split(".");
    const forged = `${Buffer.from(JSON.stringify([t.accountA, "someone-else@example.com"])).toString("base64url")}.${sig}`;
    for (const bad of [forged, `${payload}.${"A".repeat(sig.length)}`, "garbage", ""]) {
      expect((await fetch(`${t.base}/api/public/unsubscribe?t=${bad}`, { method: "POST" })).status, bad).toBe(400);
      expect((await fetch(`${t.base}/api/public/unsubscribe?t=${bad}`)).status, bad).toBe(400);
    }
    expect((await t.rowsA(`SELECT 1 FROM customers WHERE email IN ('victim@example.com','someone-else@example.com')`)).length).toBe(0);
    // A token made for another purpose with the same secret does not work here.
    expect((await fetch(`${t.base}/api/public/unsubscribe?t=${signToken("other", t.accountA, "victim@example.com")}`, { method: "POST" })).status).toBe(400);
  });
});

describe("copies and reply-all (task 85)", () => {
  it("a reply copies whoever the customer copied, by default, and records it on the message", async () => {
    const id = await mail({ from: "cc1@example.com", cc: "Boss <boss@example.com>, accounts@example.com", subject: "Fleet", text: "Do you ship parts?" });
    calls = [];
    expect((await post(`/api/desk/conversations/${id}/reply`, { body: "Yes we do." })).sent).toBe(true);
    expect(calls[0]).toMatchObject({ to: "cc1@example.com", cc: ["boss@example.com", "accounts@example.com"] });
    expect((await t.rowsA(`SELECT cc FROM messages WHERE conversation_id = $1 AND sender = 'person'`, [id]))[0].cc).toEqual(["boss@example.com", "accounts@example.com"]);
  });

  it("the person can copy nobody, or only some of them", async () => {
    const id = await mail({ from: "cc2@example.com", cc: "boss2@example.com, accounts2@example.com", text: "Do you ship parts?" });
    calls = [];
    await post(`/api/desk/conversations/${id}/reply`, { body: "Just to you.", cc: [] });
    await t.mailIn({ from: "cc2@example.com", cc: "boss2@example.com, accounts2@example.com", text: "And the price?" });
    await post(`/api/desk/conversations/${id}/reply`, { body: "To you and your boss.", cc: ["BOSS2@example.com"] });
    expect(calls.map((c) => c.cc)).toEqual([undefined, ["boss2@example.com"]]);
  });

  it("the desk cannot copy a stranger: an address the customer never put on the conversation is refused, and nothing goes", async () => {
    const id = await mail({ from: "cc3@example.com", cc: "known@example.com", text: "Do you ship parts?" });
    calls = [];
    const out = await post(`/api/desk/conversations/${id}/reply`, { body: "Yes.", cc: ["known@example.com", "stranger@example.com"] });
    expect(out.sent).toBe(false); expect(out.refused).toBe("Nothing was sent: stranger@example.com is not on this conversation, so it cannot be copied.");
    expect(calls).toEqual([]);
    const { sendToCustomer, MAX_COPIES } = await import("../src/server/sendDoor");
    expect(MAX_COPIES).toBe(10);
    await t.textIn({ From: "+12025550142", Body: "Do you ship parts?" });
    const text = (await t.rowsA(`SELECT id FROM conversations WHERE visitor_key = '+12025550142'`))[0].id;
    expect((await post(`/api/desk/conversations/${text}/reply`, { body: "Yes.", cc: ["known@example.com"] })).refused).toMatch(/only an email/i);
    void sendToCustomer;
  });

  it("a copy to someone who opted out or bounced is left off, and the person is told which", async () => {
    const id = await mail({ from: "cc4@example.com", cc: "fine@example.com, stopped@example.com", text: "Do you ship parts?" });
    await t.mailIn({ from: "stopped@example.com", subject: "unsubscribe", text: "unsubscribe" });
    calls = [];
    const out = await post(`/api/desk/conversations/${id}/reply`, { body: "Yes we do." });
    expect(out).toMatchObject({ sent: true, droppedCopies: ["stopped@example.com"] });
    expect(calls[0].cc).toEqual(["fine@example.com"]);
  });
});

describe("attachments out (task 79)", () => {
  it("a reply can carry files, tied to the approved draft; they show on the sent message", async () => {
    const id = await mail({ from: "out1@example.com", text: "Do you ship parts?" });
    calls = [];
    const out = await post(`/api/desk/conversations/${id}/reply`, { body: "Price list attached.", files: [{ name: "prices.pdf", mime: "application/pdf", contentBase64: b64("%PDF-1.4 prices") }] });
    expect(out.sent).toBe(true);
    expect(calls[0].attachments!.map((a) => [a.filename, a.content.toString()])).toEqual([["prices.pdf", "%PDF-1.4 prices"]]);
    const last = ((await t.call(t.cookieA, `/api/desk/conversations/${id}`)).body.messages as Array<any>).at(-1);
    expect(last.files.map((f: any) => f.filename)).toEqual(["prices.pdf"]);
  });

  it("refuses a program or an oversized file before anything is sent, and refuses files on a text", async () => {
    const id = await mail({ from: "out2@example.com", text: "Do you ship parts?" });
    calls = [];
    expect((await post(`/api/desk/conversations/${id}/reply`, { body: "Run this.", files: [{ name: "setup.exe", contentBase64: b64("MZ") }] })).refused).toMatch(/setup\.exe cannot be attached because that kind of file can run as a program/);
    await t.textIn({ From: "+12025550144", Body: "Do you ship parts?" });
    const text = (await t.rowsA(`SELECT id FROM conversations WHERE visitor_key = '+12025550144'`))[0].id;
    // A text can carry a small picture and nothing else.
    expect((await post(`/api/desk/conversations/${text}/reply`, { body: "See file.", files: [{ name: "a.txt", mime: "text/plain", contentBase64: b64("x") }] })).refused).toMatch(/a\.txt cannot go with this message\. Only JPEG, PNG or GIF pictures/);
    expect(calls).toEqual([]);
  });
});

describe("the acknowledgement needs a standing yes (task 87)", () => {
  const ACK = "Thanks for writing to Harbor Bikes. A person will read your message and reply.";
  it("with no standing yes nothing is sent, whether the text is missing or saved but not approved", async () => {
    calls = [];
    await mail({ from: "ack0@example.com", subject: "First", text: "Do you ship parts?" });
    await post("/api/desk/acknowledgement", { text: ACK, approve: false });
    await mail({ from: "ack1@example.com", subject: "First", text: "Do you ship parts?" });
    expect(calls).toEqual([]);
    const { sendToCustomer } = await import("../src/server/sendDoor");
    const id = (await t.rowsA(`SELECT id FROM conversations WHERE visitor_email = 'ack1@example.com'`))[0].id;
    const direct = await sendToCustomer({ account: { id: t.accountA, name: "Harbor Bikes" }, approval: { by: "standing", what: "acknowledgement" }, channel: "email", to: "ack1@example.com", body: ACK, conversationId: id, inReplyTo: null });
    expect(direct.sent).toBe(false); expect(direct.refused).toMatch(/nobody has approved an acknowledgement/);
  });

  it("once a person approves the exact words, a new email ticket gets it once; a second mail on the ticket does not", async () => {
    expect(await post("/api/desk/acknowledgement", { text: ACK, approve: true })).toMatchObject({ ok: true, approved: true });
    calls = [];
    const id = await mail({ from: "ack2@example.com", subject: "Gears", text: "Do you ship parts?" });
    expect(calls.map((c) => [c.to, c.body])).toEqual([["ack2@example.com", ACK]]);
    await t.mailIn({ from: "ack2@example.com", subject: "Re: Gears", text: "Hello?" });
    expect(calls.length).toBe(1);
    expect((await t.rowsA(`SELECT detail FROM audit WHERE conversation_id = $1 AND action = 'sent'`, [id]))[0].detail.standing).toBe("acknowledgement");
    expect((await t.rowsA(`SELECT body FROM messages WHERE conversation_id = $1 AND sender = 'system'`, [id]))[0].body).toMatch(/^Acknowledgement sent/);
    // The draft still waits for a person: the acknowledgement answers nothing.
    expect((await t.waitingDraft(id)).approved_by).toBeNull();
  });

  it("the standing yes covers those words only: other words, another channel or a copy are refused at the door", async () => {
    const { sendToCustomer } = await import("../src/server/sendDoor");
    const id = (await t.rowsA(`SELECT id FROM conversations WHERE visitor_email = 'ack2@example.com'`))[0].id;
    const base = { account: { id: t.accountA, name: "Harbor Bikes" }, approval: { by: "standing" as const, what: "acknowledgement" as const }, to: "ack2@example.com", conversationId: id, inReplyTo: null };
    calls = [];
    expect((await sendToCustomer({ ...base, channel: "email", body: "Your refund is approved." })).refused).toMatch(/not the words that were approved/);
    expect((await sendToCustomer({ ...base, channel: "text", to: "+12025550145", body: ACK })).refused).toMatch(/by email only/);
    expect((await sendToCustomer({ ...base, channel: "email", body: ACK, cc: ["boss@example.com"] })).refused).toMatch(/sender only/);
    expect((await sendToCustomer({ ...base, approval: { by: "standing", what: "anything" } as never, channel: "email", body: ACK })).sent).toBe(false);
    expect(calls).toEqual([]);
  });

  it("never goes to automatic mail, to someone who opted out, or after the words are changed without a new yes", async () => {
    calls = [];
    await t.mailIn({ from: "noreply@example.com", subject: "Notice", text: "Your parcel shipped." });
    await t.mailIn({ from: "ack3@example.com", subject: "unsubscribe", text: "unsubscribe" });
    await t.mailIn({ from: "ack3@example.com", subject: "Another thing", text: "Do you ship parts?" });
    expect(calls).toEqual([]);
    expect(await post("/api/desk/acknowledgement", { text: `${ACK} We reply within an hour.`, approve: false })).toMatchObject({ approved: false });
    await mail({ from: "ack4@example.com", subject: "New", text: "Do you ship parts?" });
    expect(calls).toEqual([]);
    await post("/api/desk/acknowledgement", { text: null, approve: false });
  });
});

describe("send later and undo send (task 88)", () => {
  const account = () => ({ id: t.accountA, name: "Harbor Bikes", text_line: "+12025550100" });
  it("a reply set for later waits with its yes on record, nothing leaves, and it goes when its time comes", async () => {
    const { sendDue } = await import("../src/server/desk");
    const id = await mail({ from: "later1@example.com", text: "Do you ship parts?" });
    calls = [];
    const at = new Date(Date.now() + 3600_000).toISOString();
    const out = await post(`/api/desk/conversations/${id}/reply`, { body: "Yes we do.", sendAt: at });
    expect(out).toMatchObject({ sent: false, scheduledFor: at });
    expect((await t.rowsA(`SELECT status, approved_by FROM drafts WHERE id = $1`, [out.draftId]))[0]).toEqual({ status: "scheduled", approved_by: t.userA });
    expect(await sendDue(account(), new Date(Date.now() + 3599_000))).toEqual({ sent: [], refused: [] });
    expect(calls).toEqual([]);
    expect(await sendDue(account(), new Date(Date.now() + 3601_000))).toEqual({ sent: [out.draftId], refused: [] });
    expect(calls.map((c) => c.to)).toEqual(["later1@example.com"]);
    expect(await sendDue(account(), new Date(Date.now() + 7200_000))).toEqual({ sent: [], refused: [] });
    expect(calls.length).toBe(1);
    expect((await t.rowsA(`SELECT action FROM audit WHERE conversation_id = $1 AND action IN ('send_scheduled','sent') ORDER BY id`, [id])).map((a) => a.action)).toEqual(["send_scheduled", "sent"]);
  });

  it("undo within the account's window takes the reply back: nothing goes, the yes is cleared, and it is a draft again", async () => {
    const { sendDue } = await import("../src/server/desk");
    await post("/api/desk/settings", { undoSeconds: 20 });
    const id = await mail({ from: "undo1@example.com", text: "Do you ship parts?" });
    calls = [];
    const out = await post(`/api/desk/conversations/${id}/reply`, { body: "Sent by mistake." });
    expect(out.sent).toBe(false); expect(new Date(out.scheduledFor).getTime() - Date.now()).toBeGreaterThan(15_000);
    expect((await post(`/api/desk/drafts/${out.draftId}/undo`, {}, t.cookieB)).ok).toBe(false);
    expect((await post(`/api/desk/drafts/${out.draftId}/undo`, {})).ok).toBe(true);
    expect(await sendDue(account(), new Date(Date.now() + 60_000))).toEqual({ sent: [], refused: [] });
    expect(calls).toEqual([]);
    expect((await t.rowsA(`SELECT status, approved_by FROM drafts WHERE id = $1`, [out.draftId]))[0]).toEqual({ status: "waiting", approved_by: null });
    expect((await post(`/api/desk/drafts/${out.draftId}/undo`, {})).ok).toBe(false);
    // Without undo, it goes after the window.
    const again = await post(`/api/desk/drafts/${out.draftId}/send`, { body: "The right words." });
    await sendDue(account(), new Date(Date.now() + 21_000));
    expect(calls.map((c) => c.body)).toEqual(["The right words."]);
    expect((await post(`/api/desk/drafts/${again.draftId}/undo`, {})).why).toMatch(/already gone/);
    await post("/api/desk/settings", {});
  });

  it("a scheduled reply is still checked at the door when its time comes: if the customer opted out meanwhile, it does not go and staff are told", async () => {
    const { sendDue } = await import("../src/server/desk");
    const id = await mail({ from: "later2@example.com", text: "Do you ship parts?" });
    calls = [];
    const out = await post(`/api/desk/conversations/${id}/reply`, { body: "Yes we do.", sendAt: new Date(Date.now() + 600_000).toISOString() });
    await t.mailIn({ from: "later2@example.com", subject: "unsubscribe", text: "unsubscribe" });
    expect(await sendDue(account(), new Date(Date.now() + 601_000))).toEqual({ sent: [], refused: [out.draftId] });
    expect(calls).toEqual([]);
    expect((await t.rowsA(`SELECT status, approved_by FROM drafts WHERE id = $1`, [out.draftId]))[0]).toEqual({ status: "waiting", approved_by: null });
    expect((await t.rowsA(`SELECT body FROM alerts WHERE conversation_id = $1 AND kind = 'scheduled_not_sent'`, [id]))[0].body).toMatch(/asked not to be contacted/);
  });

  it("a scheduled reply cannot be scheduled twice or changed without undoing it, and a bad time is refused", async () => {
    const id = await mail({ from: "later3@example.com", text: "Do you ship parts?" });
    const out = await post(`/api/desk/conversations/${id}/reply`, { body: "Yes we do.", sendAt: new Date(Date.now() + 600_000).toISOString() });
    expect((await post(`/api/desk/drafts/${out.draftId}/send`, { body: "Changed words." })).refused).toMatch(/already on its way/);
    expect((await post(`/api/desk/conversations/${id}/reply`, { body: "Another.", sendAt: "whenever" })).refused).toMatch(/time could not be read/);
  });
});
