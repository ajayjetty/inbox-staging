import { afterAll, beforeAll, describe, expect, it } from "vitest";
import crypto from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { boot, type Booted } from "./helper";

process.env.INBOX_TEST_PRIVATE_TARGETS = "yes";
const SECRET = "shared-secret-for-the-fake-system";
let t: Booted;
let leo = "", system: http.Server, base = "";
/** The fake outside system: an order book, refunds kept by their key, and a record of every call it got. */
const world = { orders: new Map<string, any>([["5512", { number: "5512", status: "delivered", total: 89, currency: "USD", placedAt: "2027-01-04T10:00:00Z", items: [{ name: "Helmet", quantity: 1 }], email: "act1@example.com" }]]),
  refunds: new Map<string, { id: string; order: string; amount: number }>(), contacts: [] as any[], calls: [] as Array<{ method: string; path: string; signed: boolean; body: any }>, hooks: [] as Array<{ signed: boolean; body: any }>, mode: "ok" as "ok" | "down" | "refuse", custom: [] as any[] };
beforeAll(async () => {
  t = await boot();
  const res = await fetch(`${t.base}/api/login`, { method: "POST", headers: { "content-type": "application/json", "x-inbox": "1" }, body: JSON.stringify(t.DEMO.a.second) });
  leo = (res.headers.get("set-cookie") ?? "").split(";")[0];
  system = http.createServer((req, res) => { let raw = ""; req.on("data", (c) => { raw += c; }); req.on("end", () => {
    const want = crypto.createHmac("sha256", SECRET).update(`${req.headers["x-inbox-time"]}.${raw}`).digest("hex");
    const signed = req.headers["x-inbox-signature"] === want && Math.abs(Date.now() - Number(req.headers["x-inbox-time"])) < 60_000;
    const body = raw ? JSON.parse(raw) : null, url = req.url ?? "";
    const send = (status: number, data: unknown) => { res.statusCode = status; res.setHeader("content-type", "application/json"); res.end(JSON.stringify(data)); };
    if (url === "/hook") { world.hooks.push({ signed, body }); return send(200, { ok: true }); }
    world.calls.push({ method: req.method ?? "", path: url, signed, body });
    if (!signed) return send(401, { message: "bad signature" });
    if (world.mode === "down") return send(503, { message: "try later" });
    if (url === "/custom/says-no") return send(200, { ok: false, message: "the warehouse is closed" });
    if (url === "/custom/warranty") { world.custom.push(body); return body.input.serial === "BAD" ? send(422, { message: "that serial number is not ours" }) : send(200, { ok: true, message: `Warranty for ${body.input.serial} extended by ${body.input.months} months.` }); }
    const order = /^\/orders\/(.+)$/.exec(url);
    if (order && req.method === "GET") { const o = world.orders.get(decodeURIComponent(order[1])); return o ? send(200, o) : send(404, { message: "no such order" }); }
    if (url === "/refunds") {
      if (world.mode === "refuse") return send(422, { message: "this order was already refunded in full" });
      if (!world.orders.has(body.order)) return send(404, {});
      const had = world.refunds.get(body.idempotencyKey);
      if (had) return send(200, { id: had.id, status: "done" });
      const made = { id: `R-${world.refunds.size + 1}`, order: body.order, amount: body.amount };
      world.refunds.set(body.idempotencyKey, made);
      return send(200, { id: made.id, status: "done" });
    }
    if (url === "/contacts") { world.contacts.push(body); return send(200, { ok: true }); }
    send(404, {});
  }); });
  await new Promise<void>((r) => system.listen(0, "127.0.0.1", () => r()));
  base = `http://127.0.0.1:${(system.address() as AddressInfo).port}`;
});
afterAll(async () => { delete process.env.INBOX_TEST_PRIVATE_TARGETS; await new Promise((r) => system.close(() => r(null))); await t.stop(); });

const post = (path: string, body: unknown, cookie = t.cookieA) => t.call(cookie, path, body).then((r) => r.body);
const ticket = async (from: string, text = "Hello") => (await t.mailIn({ from, text })).body.conversationId as number;
const runs = async (id: number) => (await t.call(t.cookieA, `/api/desk/conversations/${id}`)).body.actions as Array<any>;
const settle = () => new Promise((r) => setTimeout(r, 150));

describe("actions need a yes (task 109)", () => {
  it("the list is typed: each action has a name, a label, named inputs, and says whether it changes anything", async () => {
    const got = (await t.call(t.cookieA, "/api/desk/actions")).body;
    expect(got.actions.map((a: any) => [a.name, a.changes, a.inputs.map((i: any) => `${i.key}:${i.kind}${i.required ? "!" : ""}`).join(",")])).toEqual([
      ["lookup_order", false, "order:text!"], ["refund", true, "order:text!,amount:number!,reason:text!"], ["update_contact", true, "email:text,phone:text,address:text"]]);
    expect(got.connected).toBeNull();
  });

  it("a proposal writes down what would happen and runs nothing; with no order system connected, approving it does nothing and says so", async () => {
    const id = await ticket("act0@example.com");
    const p = await post(`/api/desk/conversations/${id}/actions`, { action: "lookup_order", input: { order: "5512" } });
    expect(p).toMatchObject({ ok: true, preview: "Look up order 5512 in your order system. Nothing is changed there." });
    expect(world.calls).toEqual([]);
    expect(await runs(id)).toMatchObject([{ action: "lookup_order", status: "proposed", approved_by: null }]);
    const out = await post(`/api/desk/actions/${p.id}/approve`, {});
    expect(out).toMatchObject({ ok: false, status: "failed", said: "It was not done: no order system is connected." });
    expect(world.calls).toEqual([]);
  });

  it("the order system's address must be on the public internet and needs a real secret; the secret is stored encrypted", async () => {
    delete process.env.INBOX_TEST_PRIVATE_TARGETS;
    try { expect((await post("/api/desk/connector", { baseUrl: base, secret: SECRET })).why).toMatch(/private network/); expect((await post("/api/desk/connector", { baseUrl: "file:///etc/passwd", secret: SECRET })).ok).toBe(false); }
    finally { process.env.INBOX_TEST_PRIVATE_TARGETS = "yes"; }
    expect((await post("/api/desk/connector", { baseUrl: base, secret: "short" })).why).toMatch(/at least 16 characters/);
    expect((await post("/api/desk/connector", { baseUrl: base, secret: SECRET })).ok).toBe(true);
    expect((await t.rowsA(`SELECT secret_enc FROM connectors`))[0].secret_enc).not.toContain(SECRET);
    expect((await t.call(t.cookieA, "/api/desk/actions")).body.connected).toBe(base);
    expect((await t.call(t.cookieB, "/api/desk/actions")).body.connected).toBeNull();
  });

  it("there is no way to run an action except approving a proposal: no address runs one directly, and another account cannot approve it", async () => {
    const id = await ticket("act9@example.com");
    const p = await post(`/api/desk/conversations/${id}/actions`, { action: "refund", input: { order: "5512", amount: 5, reason: "test" } });
    world.calls.length = 0;
    for (const path of [`/api/desk/actions/${p.id}/run`, `/api/desk/actions/${p.id}`, `/api/desk/conversations/${id}/actions/run`]) expect([403, 404], path).toContain((await t.call(t.cookieA, path, {})).status); // no such address: refused by the rule table, or not found
    expect((await post(`/api/desk/actions/${p.id}/approve`, {}, t.cookieB)).ok).toBe(false);
    expect((await fetch(`${t.base}/api/desk/actions/${p.id}/approve`, { method: "POST", headers: { "x-inbox": "1" } })).status).toBe(401);
    expect(world.calls).toEqual([]);
    expect((await post(`/api/desk/actions/${p.id}/cancel`, {})).ok).toBe(true);
    expect((await post(`/api/desk/actions/${p.id}/approve`, {})).why).toMatch(/no longer waiting/);
    expect(world.refunds.size).toBe(0);
    const src = (await import("node:fs")).readFileSync("src/server/actions.ts", "utf8");
    expect(src.match(/def\.run\(/g)?.length).toBe(1);
  });

  it("checks inputs against the action's own list: required, numbers above zero, unknown keys dropped, unknown action refused", async () => {
    const id = await ticket("act8@example.com");
    const p = (action: string, input: unknown) => post(`/api/desk/conversations/${id}/actions`, { action, input });
    expect((await p("refund", { order: "5512", reason: "x" })).why).toBe("Amount is needed.");
    expect((await p("refund", { order: "5512", amount: -3, reason: "x" })).why).toBe("Amount must be a number above zero.");
    expect((await p("refund", { order: "5512", amount: "ten", reason: "x" })).why).toBe("Amount must be a number above zero.");
    expect((await p("update_contact", {})).why).toBe("Give at least one thing to do.");
    expect((await p("delete_everything", {})).why).toBe("There is no such action.");
    const ok = await p("lookup_order", { order: "5512", evil: "DROP TABLE" });
    expect((await t.rowsA(`SELECT input FROM action_runs WHERE id = $1`, [ok.id]))[0].input).toEqual({ order: "5512" });
    expect((await post(`/api/desk/conversations/999999/actions`, { action: "lookup_order", input: { order: "1" } })).ok).toBe(false);
  });
});

describe("look up an order, read-only (task 110)", () => {
  it("after a yes it asks the order system once, signed, and shows what it found; nothing is changed there", async () => {
    const id = await ticket("act1@example.com");
    const p = await post(`/api/desk/conversations/${id}/actions`, { action: "lookup_order", input: { order: "5512" } });
    world.calls.length = 0;
    const out = await post(`/api/desk/actions/${p.id}/approve`, {});
    expect(out).toMatchObject({ ok: true, status: "done", said: "Order 5512: delivered, total 89.00 USD, placed 2027-01-04. Items: 1 x Helmet." });
    expect(world.calls).toMatchObject([{ method: "GET", path: "/orders/5512", signed: true }]);
    expect((await runs(id))[0]).toMatchObject({ status: "done", approved_by: t.userA, said: out.said });
    expect((await t.rowsA(`SELECT action FROM audit WHERE conversation_id = $1 AND action LIKE 'action_%' ORDER BY id`, [id])).map((a) => a.action)).toEqual(["action_proposed", "action_approved", "action_done"]);
  });

  it("an order that does not exist is said plainly, and a system that is down is reported without guessing", async () => {
    const id = await ticket("act2@example.com");
    const a = await post(`/api/desk/conversations/${id}/actions`, { action: "lookup_order", input: { order: "0000" } });
    expect((await post(`/api/desk/actions/${a.id}/approve`, {})).said).toBe("There is no order 0000 in your order system.");
    world.mode = "down";
    try {
      const b = await post(`/api/desk/conversations/${id}/actions`, { action: "lookup_order", input: { order: "5512" } });
      expect(await post(`/api/desk/actions/${b.id}/approve`, {})).toMatchObject({ ok: false, status: "failed", said: "The other system did not answer (the system answered 503)." });
    } finally { world.mode = "ok"; }
  });

  it("when a customer names an order, a lookup is proposed for a person to approve; it is not run", async () => {
    world.calls.length = 0;
    const id = await ticket("act3@example.com", "Hi, where is my order #5512? It has been a week.");
    await settle();
    expect(await runs(id)).toMatchObject([{ action: "lookup_order", input: { order: "5512" }, status: "proposed", proposed_by: "model" }]);
    expect(world.calls).toEqual([]);
    const { orderNumberIn } = await import("../src/server/standInReader");
    for (const [text, want] of [["order 5512", "5512"], ["my order number: A-1042 is late", "A-1042"], ["Order no. 77120", "77120"], ["order ref ab12345", "AB12345"], ["I want to order 2 helmets", null], ["in order to return it", null], ["call 5512", null]] as Array<[string, string | null]>) expect(orderNumberIn(text), text).toBe(want);
  });
});

describe("refund, prepared for a yes, run once (task 111)", () => {
  it("the proposal says the sum, the order and the reason; a yes refunds exactly that, once", async () => {
    const id = await ticket("act4@example.com");
    const p = await post(`/api/desk/conversations/${id}/actions`, { action: "refund", input: { order: "5512", amount: "25.50", reason: "Helmet arrived damaged" } });
    expect(p.preview).toBe("Refund 25.50 on order 5512. Reason: Helmet arrived damaged. This is done in your order system and cannot be undone from here.");
    expect(world.refunds.size).toBe(0);
    const out = await post(`/api/desk/actions/${p.id}/approve`, {});
    expect(out).toMatchObject({ ok: true, said: "Refunded 25.50 on order 5512. Your order system's reference: R-1." });
    expect([...world.refunds.values()]).toEqual([{ id: "R-1", order: "5512", amount: 25.5 }]);
  });

  it("a double click, and two people at the same moment, refund once", async () => {
    const id = await ticket("act5@example.com");
    const p = await post(`/api/desk/conversations/${id}/actions`, { action: "refund", input: { order: "5512", amount: 10, reason: "Late delivery" } });
    const before = world.refunds.size; world.calls.length = 0;
    const outs = await Promise.all([post(`/api/desk/actions/${p.id}/approve`, {}), post(`/api/desk/actions/${p.id}/approve`, {}), post(`/api/desk/actions/${p.id}/approve`, {}, leo), post(`/api/desk/actions/${p.id}/approve`, {}, leo)]);
    expect(outs.filter((o) => o.ok).length).toBe(1);
    expect(world.calls.filter((c) => c.path === "/refunds").length).toBe(1);
    expect(world.refunds.size).toBe(before + 1);
    expect((await post(`/api/desk/actions/${p.id}/approve`, {})).why).toBe("That was already done.");
    // The same refund cannot be proposed again on the same ticket.
    expect(await post(`/api/desk/conversations/${id}/actions`, { action: "refund", input: { order: "5512", amount: 10, reason: "Late delivery" } })).toMatchObject({ ok: false, why: "That was already done on this ticket." });
  });

  it("when the order system gives no answer, it says the refund may or may not have gone, and a retry carries the same key so the system can refuse a second copy", async () => {
    const id = await ticket("act6@example.com");
    const input = { order: "5512", amount: 7, reason: "Goodwill" };
    const a = await post(`/api/desk/conversations/${id}/actions`, { action: "refund", input });
    world.mode = "down"; world.calls.length = 0;
    const failed = await post(`/api/desk/actions/${a.id}/approve`, {});
    expect(failed.ok).toBe(false); expect(failed.said).toMatch(/may or may not have been done\. Check there before trying again\./);
    world.mode = "ok";
    const b = await post(`/api/desk/conversations/${id}/actions`, { action: "refund", input });
    expect(b.ok).toBe(true); expect(b.id).not.toBe(a.id);
    expect((await post(`/api/desk/actions/${b.id}/approve`, {})).ok).toBe(true);
    const keys = world.calls.filter((c) => c.path === "/refunds").map((c) => c.body.idempotencyKey);
    expect(keys.length).toBe(2); expect(keys[0]).toBe(keys[1]);
  });

  it("a refusal by the order system is shown as its own words and nothing is marked as done", async () => {
    const id = await ticket("act7@example.com");
    const p = await post(`/api/desk/conversations/${id}/actions`, { action: "refund", input: { order: "5512", amount: 3, reason: "x" } });
    world.mode = "refuse";
    try { expect(await post(`/api/desk/actions/${p.id}/approve`, {})).toMatchObject({ ok: false, status: "failed", said: "It was not done: this order was already refunded in full." }); } finally { world.mode = "ok"; }
  });
});

describe("change of contact details (task 112)", () => {
  it("after a yes the new details are set here and in the order system, and the old address keeps its opt-out", async () => {
    await t.mailIn({ from: "moving@example.com", text: "Please change my email to moved@example.com" });
    await t.mailIn({ from: "moving@example.com", subject: "unsubscribe", text: "unsubscribe" });
    const id = (await t.rowsA(`SELECT id FROM conversations WHERE visitor_email = 'moving@example.com'`))[0].id;
    const p = await post(`/api/desk/conversations/${id}/actions`, { action: "update_contact", input: { email: "Moved@Example.com", address: "12 Quay Road" } });
    expect(p.preview).toBe("Change this customer's email to Moved@Example.com, address to 12 Quay Road (now moving@example.com), here and in your order system.");
    expect((await t.rowsA(`SELECT email FROM customers WHERE email = 'moved@example.com'`)).length).toBe(0);
    world.contacts.length = 0;
    expect((await post(`/api/desk/actions/${p.id}/approve`, {})).said).toBe("Changed email, address here and in your order system.");
    expect(world.contacts).toEqual([{ match: { email: "moving@example.com", phone: null }, set: { email: "moved@example.com", address: "12 Quay Road" } }]);
    expect((await t.rowsA(`SELECT email, fields FROM customers WHERE email = 'moved@example.com'`))[0]).toMatchObject({ email: "moved@example.com", fields: { address: "12 Quay Road" } });
  });

  it("someone who opted out stays opted out at the old address and the new one; a bounce stays behind with the old address", async () => {
    const { optedOut } = await import("../src/server/optOuts");
    const change = async (id: number, input: Record<string, string>) => { const p = await post(`/api/desk/conversations/${id}/actions`, { action: "update_contact", input }); expect((await post(`/api/desk/actions/${p.id}/approve`, {})).ok).toBe(true); };
    const o = await optedOut(t.accountA);
    expect([o.hasEmail("moving@example.com"), o.hasEmail("moved@example.com")]).toEqual([true, true]);
    await t.textIn({ From: "+12025550118", Body: "Do you ship parts?" }); await t.textIn({ From: "+12025550118", Body: "STOP" });
    await change((await t.rowsA(`SELECT id FROM conversations WHERE visitor_key = '+12025550118'`))[0].id, { phone: "+12025550119" });
    const after = await optedOut(t.accountA);
    expect([after.hasLine("+12025550118"), after.hasLine("+12025550119")]).toEqual([true, true]);
    const typo = await ticket("typo-act@example.com");
    await t.rowsA(`UPDATE customers SET email_bounced = true WHERE email = 'typo-act@example.com'`);
    await change(typo, { email: "fixed-act@example.com" });
    expect((await t.rowsA(`SELECT email_bounced FROM customers WHERE email = 'fixed-act@example.com'`))[0].email_bounced).toBe(false);
  });
});

describe("a builder's own action, and outgoing webhooks (task 113)", () => {
  it("a custom action is called with a signed request after a yes, and its answer is shown; its refusal is shown as its own words", async () => {
    expect((await post("/api/desk/custom-actions", { name: "extend_warranty", label: "Extend the warranty", url: `${base}/custom/warranty`, inputs: [{ key: "serial", label: "Serial number", required: true }, { key: "months", label: "Months", kind: "number", required: true }] })).ok).toBe(true);
    expect((await post("/api/desk/custom-actions", { name: "refund", label: "x", url: `${base}/x` })).why).toMatch(/built-in/);
    expect((await post("/api/desk/custom-actions", { name: "Bad Name", label: "x", url: `${base}/x` })).ok).toBe(false);
    const id = await ticket("Wim Custom <custom1@example.com>");
    const p = await post(`/api/desk/conversations/${id}/actions`, { action: "extend_warranty", input: { serial: "HB-7781", months: 12 } });
    expect(p.preview).toMatch(/^Run "Extend the warranty" at 127\.0\.0\.1:\d+ with: Serial number = HB-7781, Months = 12\./);
    world.custom.length = 0;
    expect((await post(`/api/desk/actions/${p.id}/approve`, {})).said).toBe("Warranty for HB-7781 extended by 12 months.");
    expect(world.custom[0]).toMatchObject({ action: "extend_warranty", input: { serial: "HB-7781", months: 12 }, ticket: id, customer: { name: "Wim Custom", email: "custom1@example.com" } });
    expect(world.calls.at(-1)).toMatchObject({ path: "/custom/warranty", signed: true });
    const bad = await post(`/api/desk/conversations/${id}/actions`, { action: "extend_warranty", input: { serial: "BAD", months: 1 } });
    expect((await post(`/api/desk/actions/${bad.id}/approve`, {})).said).toBe("It was not done: that serial number is not ours.");
    expect((await t.call(t.cookieB, "/api/desk/actions")).body.actions.map((a: any) => a.name)).not.toContain("extend_warranty");
  });

  it("a webhook is told, with a signed call, when a ticket is made, a message arrives, a reply is sent and an action is done", async () => {
    expect((await post("/api/desk/webhooks", { url: `${base}/hook`, secret: "short", events: ["reply.sent"] })).ok).toBe(false);
    expect((await post("/api/desk/webhooks", { url: `${base}/hook`, secret: SECRET, events: ["nonsense"] })).ok).toBe(false);
    expect((await post("/api/desk/webhooks", { url: `${base}/hook`, secret: SECRET, events: ["ticket.created", "message.received", "reply.sent", "action.done"] })).ok).toBe(true);
    world.hooks.length = 0;
    const id = await ticket("hook1@example.com", "Can I return an unused item?");
    await settle();
    await post(`/api/desk/conversations/${id}/reply`, { body: "Yes, within 30 days." });
    const p = await post(`/api/desk/conversations/${id}/actions`, { action: "lookup_order", input: { order: "5512" } });
    await post(`/api/desk/actions/${p.id}/approve`, {});
    await settle();
    expect(world.hooks.every((h) => h.signed)).toBe(true);
    expect(world.hooks.map((h) => h.body.event).sort()).toEqual(["action.done", "message.received", "reply.sent", "ticket.created"]);
    expect(world.hooks.find((h) => h.body.event === "message.received")!.body.data).toMatchObject({ ticket: id, channel: "email", from: "hook1@example.com" });
    expect(world.hooks.find((h) => h.body.event === "reply.sent")!.body.data).toMatchObject({ ticket: id, body: "Yes, within 30 days." });
    const list = (await t.call(t.cookieA, "/api/desk/webhooks")).body.webhooks as Array<any>;
    expect(list[0].recent.every((r: any) => r.ok && r.status === 200)).toBe(true);
    expect(JSON.stringify(list)).not.toContain(SECRET);
    expect((await t.call(t.cookieB, "/api/desk/webhooks")).body.webhooks).toEqual([]);
  });

  it("a card number never leaves by a webhook, and a webhook can be switched off and on again", async () => {
    const id = (await t.rowsA(`SELECT id FROM webhooks`))[0].id;
    world.hooks.length = 0;
    await ticket("hookcard@example.com", "My card is 4242 4242 4242 4242, please refund."); await settle();
    expect(JSON.stringify(world.hooks)).toContain("[card number removed]"); expect(JSON.stringify(world.hooks)).not.toContain("4242");
    expect((await post("/api/desk/webhooks", { id, active: false })).ok).toBe(true);
    expect((await post("/api/desk/webhooks", { id, active: true }, t.cookieB)).ok).toBe(false);
    world.hooks.length = 0;
    await ticket("hookoff@example.com", "Hello"); await settle();
    expect(world.hooks).toEqual([]);
    expect(await t.rowsA(`SELECT active FROM webhooks`)).toEqual([{ active: false }]);
    await post("/api/desk/webhooks", { id, active: true });
    await ticket("hookon@example.com", "Hello"); await settle();
    expect(world.hooks.length).toBeGreaterThan(0);
  });

  it("a webhook that is down is logged as failed and nothing on the desk waits for it or breaks", async () => {
    await t.rowsA(`UPDATE webhooks SET url = 'http://127.0.0.1:9/nobody-home'`);
    const id = await ticket("hook2@example.com", "Do you ship parts?");
    expect((await post(`/api/desk/conversations/${id}/reply`, { body: "Yes." })).sent).toBe(true);
    await settle(); await settle();
    expect((await t.rowsA(`SELECT ok FROM webhook_log ORDER BY id DESC LIMIT 1`))[0].ok).toBe(false);
    await t.rowsA(`UPDATE webhooks SET active = false`);
  });
});

describe("customer fields and custom fields (task 119)", () => {
  it("an account defines its own fields, values are checked by kind, and they stay inside the account", async () => {
    for (const f of [{ key: "plan", label: "Plan", kind: "choice", choices: ["Basic", "Plus"] }, { key: "last_order", label: "Last order number", kind: "text" }, { key: "bikes_owned", label: "Bikes owned", kind: "number" }, { key: "member_since", label: "Member since", kind: "date" }]) expect((await post("/api/desk/fields", f)).ok, f.key).toBe(true);
    expect((await post("/api/desk/fields", { key: "email" })).why).toMatch(/used by the desk/);
    expect((await post("/api/desk/fields", { key: "Bad Key" })).ok).toBe(false);
    expect((await post("/api/desk/fields", { key: "tier", kind: "choice", choices: [] })).why).toMatch(/needs its choices/);
    await t.mailIn({ from: "Fia Field <fields1@example.com>", text: "Hello" });
    const cid = (await t.rowsA(`SELECT id FROM customers WHERE email = 'fields1@example.com'`))[0].id;
    expect((await post(`/api/desk/customers/${cid}/fields`, { values: { member_since: "2027-02-31" } })).why).toMatch(/must be a date/);
    expect((await post(`/api/desk/customers/${cid}/fields`, { values: { plan: "Plus", last_order: "5512", bikes_owned: "3", member_since: "2026-05-01" } })).fields).toEqual({ plan: "Plus", last_order: "5512", bikes_owned: 3, member_since: "2026-05-01" });
    expect((await post(`/api/desk/customers/${cid}/fields`, { values: { plan: "Gold" } })).why).toBe("Plan must be one of: Basic, Plus.");
    expect((await post(`/api/desk/customers/${cid}/fields`, { values: { bikes_owned: "many" } })).why).toBe("Bikes owned must be a number.");
    expect((await post(`/api/desk/customers/${cid}/fields`, { values: { member_since: "last spring" } })).why).toMatch(/must be a date/);
    expect((await post(`/api/desk/customers/${cid}/fields`, { values: { shoe_size: "44" } })).why).toBe("There is no field called shoe_size.");
    expect((await post(`/api/desk/customers/${cid}/fields`, { values: { bikes_owned: "" } })).fields).toEqual({ plan: "Plus", last_order: "5512", member_since: "2026-05-01" });
    expect((await t.call(t.cookieA, `/api/desk/customers/${cid}`)).body.customer.fields.plan).toBe("Plus");
    expect((await t.call(t.cookieB, "/api/desk/fields")).body.fields).toEqual([]);
    expect((await post(`/api/desk/customers/${cid}/fields`, { values: { plan: "Basic" } }, t.cookieB)).ok).toBe(false);
  });

  it("a saved reply can use a custom field, and one with no value is left visible", async () => {
    expect((await post("/api/desk/saved-replies", { title: "Plan note", body: "Hi {{first_name}}, you are on the {{field_plan}} plan with {{field_bikes_owned}} bikes." })).ok).toBe(true);
    expect((await post("/api/desk/saved-replies", { title: "Bad field", body: "{{field_shoe_size}}" })).ok).toBe(false);
    const reply = ((await t.call(t.cookieA, "/api/desk/saved-replies")).body.replies as Array<any>).find((r) => r.title === "Plan note");
    const conv = (await t.rowsA(`SELECT id FROM conversations WHERE visitor_email = 'fields1@example.com'`))[0].id;
    expect(await post(`/api/desk/saved-replies/${reply.id}/fill`, { conversationId: conv })).toMatchObject({ text: "Hi Fia, you are on the Plus plan with {{field_bikes_owned}} bikes.", missing: ["field_bikes_owned"] });
  });
});

describe("limits per action (task 120)", () => {
  it("a sum over the account's limit cannot even be proposed, and the refusal is recorded", async () => {
    expect((await post("/api/desk/action-limits", { action: "refund", maxAmount: 50, maxPerDay: null })).ok).toBe(true);
    expect((await post("/api/desk/action-limits", { action: "nonsense", maxAmount: 1 })).ok).toBe(false);
    expect((await post("/api/desk/action-limits", { action: "refund", maxAmount: -1 })).ok).toBe(false);
    const id = await ticket("limit1@example.com");
    const over = await post(`/api/desk/conversations/${id}/actions`, { action: "refund", input: { order: "5512", amount: 50.01, reason: "Too much" } });
    expect(over).toMatchObject({ ok: false, why: '50.01 is over this account\'s limit of 50.00 for "Refund an order".' });
    expect((await t.rowsA(`SELECT 1 FROM audit WHERE conversation_id = $1 AND action = 'action_refused'`, [id])).length).toBe(1);
    expect((await post(`/api/desk/conversations/${id}/actions`, { action: "refund", input: { order: "5512", amount: 50, reason: "At the limit" } })).ok).toBe(true);
  });

  it("a count per day is checked again at the moment of the yes", async () => {
    const done = (await t.rowsA(`SELECT count(*)::int n FROM action_runs WHERE action = 'refund' AND status = 'done'`))[0].n as number;
    await post("/api/desk/action-limits", { action: "refund", maxAmount: 50, maxPerDay: done + 1 });
    const a = await ticket("limit2@example.com"), b = await ticket("limit3@example.com");
    const pa = await post(`/api/desk/conversations/${a}/actions`, { action: "refund", input: { order: "5512", amount: 1, reason: "First" } });
    const pb = await post(`/api/desk/conversations/${b}/actions`, { action: "refund", input: { order: "5512", amount: 2, reason: "Second" } });
    expect(pa.ok && pb.ok).toBe(true);
    const before = world.refunds.size;
    expect((await post(`/api/desk/actions/${pa.id}/approve`, {})).ok).toBe(true);
    const second = await post(`/api/desk/actions/${pb.id}/approve`, {});
    expect(second.ok).toBe(false); expect(second.why).toMatch(/limit of \d+ a day for "Refund an order" has been reached/);
    expect(world.refunds.size).toBe(before + 1);
    expect((await post(`/api/desk/conversations/${a}/actions`, { action: "refund", input: { order: "5512", amount: 3, reason: "Third" } })).ok).toBe(false);
    // Limits are the account's own: the other account is not held by them.
    expect(((await t.call(t.cookieB, "/api/desk/actions")).body.limits)).toEqual([]);
    await post("/api/desk/action-limits", { action: "refund", maxAmount: null, maxPerDay: null });
  });
});

describe("rules no other test would miss if they broke", () => {
  it("a custom action that answers 'not ok' is not marked as done, and one at a private address cannot be saved", async () => {
    expect((await post("/api/desk/custom-actions", { name: "call_warehouse", label: "Call the warehouse", url: `${base}/custom/says-no`, inputs: [{ key: "item", label: "Item" }] })).ok).toBe(true);
    const p = await post(`/api/desk/conversations/${await ticket("says-no@example.com")}/actions`, { action: "call_warehouse", input: { item: "bell" } });
    expect(await post(`/api/desk/actions/${p.id}/approve`, {})).toMatchObject({ ok: false, status: "failed", said: "It was not done: the warehouse is closed." });
    delete process.env.INBOX_TEST_PRIVATE_TARGETS;
    try { expect((await post("/api/desk/custom-actions", { name: "inside_job", label: "Inside", url: `${base}/custom/says-no` })).ok).toBe(false); } finally { process.env.INBOX_TEST_PRIVATE_TARGETS = "yes"; }
  });

  it("an action that was already done cannot be cancelled afterwards", async () => {
    const { cancelAction } = await import("../src/server/actions");
    const p = await post(`/api/desk/conversations/${await ticket("cancel-late@example.com")}/actions`, { action: "lookup_order", input: { order: "5512" } });
    expect((await post(`/api/desk/actions/${p.id}/approve`, {})).ok).toBe(true);
    expect((await cancelAction({ accountId: t.accountA, userId: t.userA } as never, p.id)).ok).toBe(false);
    expect((await t.rowsA(`SELECT status FROM action_runs WHERE id = $1`, [p.id]))[0].status).toBe("done");
  });
});
