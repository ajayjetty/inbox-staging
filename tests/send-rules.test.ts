/** Rules of the send door, the send-once ledger and opt-outs that no other test would miss if they broke. */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { boot, type Booted } from "./helper";

let t: Booted;
let calls: string[] = [], refuse = false;
beforeAll(async () => {
  t = await boot();
  (await import("../src/server/carriers")).setCarrierForTests({ name: "fake", async send(m) { calls.push(m.to); return refuse ? { ok: false, error: "no", refusal: true } : { ok: true, id: `fake-${calls.length}` }; } });
});
beforeEach(() => { calls = []; refuse = false; });
afterAll(async () => { (await import("../src/server/carriers")).setCarrierForTests(null); await t.stop(); });

const account = () => ({ id: t.accountA, name: "Harbor Bikes", text_line: "+12025550100" });
const post = (path: string, body: unknown) => t.call(t.cookieA, path, body).then((r) => r.body);
const mail = async (from: string, extra: Record<string, unknown> = {}) => (await t.mailIn({ from, text: "Can I return an unused item?", ...extra })).body.conversationId as number;
const textConv = async (line: string) => (await t.rowsA<{ id: number }>(`SELECT id FROM conversations WHERE channel = 'text' AND visitor_key = $1`, [line]))[0].id;

describe("the send door", () => {
  it("a yes from one person is not a yes from another, and an approved draft with no words sends nothing", async () => {
    const { sendToCustomer } = await import("../src/server/sendDoor");
    const conv = await mail("gap-one@example.com"), draft = await t.waitingDraft(conv);
    await t.rowsA(`UPDATE drafts SET approved_by = $2 WHERE id = $1`, [draft.id, t.userA]);
    const order = { account: account(), channel: "email" as const, to: "gap-one@example.com", conversationId: conv, inReplyTo: draft.in_reply_to };
    expect((await sendToCustomer({ ...order, body: draft.body, approval: { by: "pressed", userId: t.userA + 1, draftId: draft.id } })).refused).toMatch(/no yes from you on record/);
    await t.rowsA(`UPDATE drafts SET body = '  ' WHERE id = $1`, [draft.id]);
    expect((await sendToCustomer({ ...order, body: "  ", approval: { by: "pressed", userId: t.userA, draftId: draft.id } })).refused).toMatch(/message is empty/);
    expect(calls).toEqual([]);
  });

  it("a stop confirmation nobody approved is refused by the door itself", async () => {
    const { sendToCustomer } = await import("../src/server/sendDoor");
    await post("/api/desk/stop-confirmation", { text: "You will get no more texts.", approve: false });
    expect((await t.rowsA(`SELECT stop_text FROM account_settings`))[0].stop_text).toBe("You will get no more texts.");
    const conv = await mail("gap-two@example.com");
    const out = await sendToCustomer({ account: account(), channel: "text", to: "+12025550111", body: "You will get no more texts.", conversationId: conv, inReplyTo: 1, approval: { by: "standing", what: "stop_confirmation" } });
    expect(out.refused).toMatch(/nobody has approved a stop confirmation/);
    expect(calls).toEqual([]);
  });

  it("a reply is copied to ten people at most, and not to an address that has bounced", async () => {
    const eleven = Array.from({ length: 11 }, (_, i) => `copy${i}@example.com`);
    const many = await mail("gap-three@example.com", { cc: eleven });
    expect((await post(`/api/desk/conversations/${many}/reply`, { body: "Yes, within 30 days." })).refused).toMatch(/at most 10 people/);
    expect(calls).toEqual([]);
    await mail("gone-copy@example.com");
    await t.rowsA(`UPDATE customers SET email_bounced = true WHERE email = 'gone-copy@example.com'`);
    const conv = await mail("gap-four@example.com", { cc: "gone-copy@example.com" });
    expect(await post(`/api/desk/conversations/${conv}/reply`, { body: "Yes, within 30 days." })).toMatchObject({ sent: true, droppedCopies: ["gone-copy@example.com"] });
  });
});

describe("the send-once ledger", () => {
  it("if the ledger cannot be written, nothing is sent", async () => {
    const { sys } = await import("../src/server/db");
    const conv = await mail("gap-five@example.com"), draft = await t.waitingDraft(conv);
    await sys((q) => q.query(`ALTER TABLE sent_messages RENAME TO sent_messages_away`));
    const { sendToCustomer } = await import("../src/server/sendDoor");
    await t.rowsA(`UPDATE drafts SET approved_by = $2 WHERE id = $1`, [draft.id, t.userA]);
    try {
      const out = await sendToCustomer({ account: account(), channel: "email", to: "gap-five@example.com", body: draft.body, conversationId: conv, inReplyTo: draft.in_reply_to, approval: { by: "pressed", userId: t.userA, draftId: draft.id } });
      expect(out.refused).toMatch(/could not be checked whether this already went/);
    } finally { await sys((q) => q.query(`ALTER TABLE sent_messages_away RENAME TO sent_messages`)); }
    expect(calls).toEqual([]);
  });

  it("a message the carrier has refused ten times is not tried an eleventh", async () => {
    const conv = await mail("gap-six@example.com"), draft = await t.waitingDraft(conv);
    refuse = true;
    for (let i = 0; i < 10; i++) expect((await post(`/api/desk/drafts/${draft.id}/send`, {})).sent).toBe(false);
    expect(calls.length).toBe(10);
    refuse = false;
    expect((await post(`/api/desk/drafts/${draft.id}/send`, {})).refused).toMatch(/refused this same message 10 times/);
    expect(calls.length).toBe(10);
  });
});

describe("opt-outs", () => {
  it("a stop on one channel does not stop the same person's other channel", async () => {
    const { optedOut } = await import("../src/server/optOuts");
    await t.rowsA(`INSERT INTO customers (account_id, email, phone, opt_out_text) VALUES ($1, 'text-stop@example.com', '+12025550112', true), ($1, 'mail-stop@example.com', '+12025550113', false)`, [t.accountA]);
    await t.rowsA(`UPDATE customers SET opt_out_email = true WHERE email = 'mail-stop@example.com'`);
    const o = await optedOut(t.accountA);
    expect([o.hasLine("+12025550112"), o.hasEmail("text-stop@example.com")]).toEqual([true, false]);
    expect([o.hasLine("+12025550113"), o.hasEmail("mail-stop@example.com")]).toEqual([false, true]);
  });

  it("any way of stopping ends the record of agreement, and an ended record is not agreement", async () => {
    const { withAccount } = await import("../src/server/db");
    const { hasConsent } = await import("../src/server/texting");
    const { recordOptOut } = await import("../src/server/optOuts");
    const agreed = (line: string) => withAccount(t.accountA, (q) => hasConsent(q, "text", line));
    for (const line of ["+12025550114", "+12025550115"]) { await t.textIn({ From: line, Body: "Do you ship parts?" }); expect(await agreed(line)).toBe(true); }
    await withAccount(t.accountA, (q) => recordOptOut(q, t.accountA, "text", "+12025550114", null, "stop"));
    expect(await agreed("+12025550114")).toBe(false);
    const id = (await t.rowsA(`SELECT id FROM customers WHERE phone = '+12025550115'`))[0].id;
    expect((await post(`/api/desk/customers/${id}/opt-out`, { channel: "text", note: "Asked on the phone" })).ok).toBe(true);
    expect(await agreed("+12025550115")).toBe(false);
  });

  it("an email opt-out outlives the erasure, and so does a second stop after opting back in", async () => {
    const { optedOut } = await import("../src/server/optOuts");
    const erase = async (where: string) => post(`/api/desk/customers/${(await t.rowsA(`SELECT id FROM customers WHERE ${where}`))[0].id}/erase`, { confirm: "delete" });
    await t.mailIn({ from: "erased-mail@example.com", subject: "unsubscribe", text: "unsubscribe" });
    expect(await erase(`email = 'erased-mail@example.com'`)).toMatchObject({ ok: true });
    expect((await optedOut(t.accountA)).hasEmail("erased-mail@example.com")).toBe(true);
    const line = "+12025550116";
    await t.textIn({ From: line, Body: "STOP" });
    await erase(`phone = '${line}'`);
    await t.textIn({ From: line, Body: "START" });
    expect((await optedOut(t.accountA)).hasLine(line)).toBe(false);
    await t.textIn({ From: line, Body: "STOP" });
    expect(await textConv(line)).toBeGreaterThan(0);
    await erase(`phone = '${line}'`);
    expect((await optedOut(t.accountA)).hasLine(line)).toBe(true);
  });
});
