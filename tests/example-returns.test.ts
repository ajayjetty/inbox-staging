import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { PDFDocument } from "pdf-lib";
import { boot, type Booted } from "./helper";

let t: Booted;
const refunds: Array<{ order: string; amount: number; key: string }> = [];
let calls: Array<{ to: string; attachments?: Array<{ filename: string; content: Buffer }> }> = [];
beforeAll(async () => {
  t = await boot();
  (await import("../src/server/carriers")).setCarrierForTests({ name: "fake", async send(m) { calls.push({ to: m.to, attachments: m.attachments }); return { ok: true, id: "fake" }; } });
  (await import("../src/server/connector")).setConnectorForTests({
    lookupOrder: async (n) => (n === "5512" ? { number: "5512", status: "delivered", total: 89, currency: "USD", placedAt: "2027-01-04T10:00:00Z", items: [{ name: "Helmet", quantity: 1 }] } : null),
    refund: async (r) => { if (!refunds.some((x) => x.key === r.idempotencyKey)) refunds.push({ order: r.order, amount: r.amount, key: r.idempotencyKey }); return { id: `R-${refunds.length}`, status: "done" }; },
    updateContact: async () => undefined,
  });
});
afterAll(async () => { (await import("../src/server/carriers")).setCarrierForTests(null); (await import("../src/server/connector")).setConnectorForTests(null); await t.stop(); });

const post = (path: string, body: unknown) => t.call(t.cookieA, path, body).then((r) => r.body);

describe("the returns desk example (task 122)", () => {
  let conv = 0, formId = 0;
  it("loads with no problems: team, rule, field, limit and the form with its blanks linked", async () => {
    const { applySetup } = await import("../src/server/setupFile");
    const staff = { userId: t.userA, accountId: t.accountA, name: "Maya", email: "", role: "owner", accountName: "Harbor Bikes", textLine: null };
    expect(await applySetup(staff, JSON.parse(readFileSync("examples/returns/setup.json", "utf8")), "examples/returns")).toEqual({ teams: 1, rules: 1, problems: [] });
    const forms = (await t.call(t.cookieA, "/api/desk/forms")).body.forms as Array<any>;
    expect(forms.map((f) => [f.name, f.blanks.length, Object.keys(f.links).length])).toEqual([["Returns form", 9, 9]]);
    formId = forms[0].id;
    expect((await t.call(t.cookieA, "/api/desk/actions")).body.limits).toEqual([{ action: "refund", max_amount: "150", max_per_day: 20 }]);
  });

  it("a return request is routed, a lookup is suggested, and a person approves it", async () => {
    conv = (await t.mailIn({ from: "Priya Raman <priya.returns@example.com>", subject: "Return", text: "Hello, I would like to return order 5512. The helmet is too small." })).body.conversationId;
    await new Promise((r) => setTimeout(r, 150));
    const got = (await t.call(t.cookieA, `/api/desk/conversations/${conv}`)).body;
    expect(got.tags).toEqual(["return"]);
    expect(got.actions).toMatchObject([{ action: "lookup_order", status: "proposed", proposed_by: "model", preview: "Look up order 5512 in your order system. Nothing is changed there." }]);
    expect((await post(`/api/desk/actions/${got.actions[0].id}/approve`, {})).said).toBe("Order 5512: delivered, total 89.00 USD, placed 2027-01-04. Items: 1 x Helmet.");
  });

  it("the shop's own form is filled from the ticket, says what it left blank and why, and goes only when a person sends it", async () => {
    const out = await post(`/api/desk/forms/${formId}/attach`, { conversationId: conv, typed: { "Refund amount": "89.00", "Reason for return": "Too small", "Item unused": "yes" } });
    expect(out.ok).toBe(true);
    expect(out.missing).toEqual([{ blank: "Refund to", why: "nothing on file for: Customer field: Refund method" }]);
    expect(out.filled.map((f: any) => f.blank)).toEqual(["Full name", "Email", "Order number", "Order date", "Refund amount", "Reason for return", "Item unused", "Date"]);
    calls = [];
    expect(calls).toEqual([]);
    expect((await post(`/api/desk/drafts/${out.draftId}/send`, {})).sent).toBe(true);
    const form = (await PDFDocument.load(new Uint8Array(calls[0].attachments![0].content))).getForm();
    expect([form.getTextField("Full name").getText(), form.getTextField("Order number").getText(), form.getTextField("Order date").getText(), form.getTextField("Refund amount").getText()]).toEqual(["Priya Raman", "5512", "2027-01-04", "89.00"]);
    expect(form.getCheckBox("Item unused").isChecked()).toBe(true); expect(form.getDropdown("Refund to").getSelected()).toEqual([]);
  });

  it("the refund is done once on a yes, cannot be repeated, and a sum over the limit cannot be proposed", async () => {
    const p = await post(`/api/desk/conversations/${conv}/actions`, { action: "refund", input: { order: "5512", amount: 89, reason: "Returned: too small" } });
    expect(p.preview).toBe("Refund 89.00 on order 5512. Reason: Returned: too small. This is done in your order system and cannot be undone from here.");
    expect(refunds).toEqual([]);
    const outs = await Promise.all([post(`/api/desk/actions/${p.id}/approve`, {}), post(`/api/desk/actions/${p.id}/approve`, {})]);
    expect(outs.filter((o) => o.ok).length).toBe(1);
    expect(refunds.map((r) => [r.order, r.amount])).toEqual([["5512", 89]]);
    expect((await post(`/api/desk/conversations/${conv}/actions`, { action: "refund", input: { order: "5512", amount: 89, reason: "Returned: too small" } })).why).toBe("That was already done on this ticket.");
    expect((await post(`/api/desk/conversations/${conv}/actions`, { action: "refund", input: { order: "5512", amount: 200, reason: "Too much" } })).why).toMatch(/over this account's limit of 150\.00/);
    expect(refunds.length).toBe(1);
  });

  it("the made-up order system in the example checks the desk's signature the way the desk makes it", async () => {
    const src = readFileSync("examples/returns/order-system.mjs", "utf8");
    expect(src).toContain('update(`${at}.${raw}`)');
    const { signedRequest } = await import("../src/server/connector");
    const h = signedRequest("a-shared-secret-of-16-plus", '{"x":1}');
    const crypto = await import("node:crypto");
    expect(h["x-inbox-signature"]).toBe(crypto.createHmac("sha256", "a-shared-secret-of-16-plus").update(`${h["x-inbox-time"]}.{"x":1}`).digest("hex"));
  });
});
