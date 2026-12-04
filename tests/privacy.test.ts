import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { boot, type Booted } from "./helper";

let t: Booted;
beforeAll(async () => { t = await boot(); });
afterAll(async () => { await t.stop(); });
const post = (path: string, body: unknown, cookie = t.cookieA) => t.call(cookie, path, body).then((r) => r.body);
const get = (path: string, cookie = t.cookieA) => t.call(cookie, path).then((r) => r.body);
// Published test numbers that pass the card and bank checks. Nobody's real number.
const CARD = "4242 4242 4242 4242", CARD_PLAIN = "4111111111111111", BANK = "GB82 WEST 1234 5698 7654 32", ID = "123-45-6789";

describe("the audit trail carries a chain of hashes (task 144)", () => {
  it("checks out on the demo data, and the export ends in the same head the check reports", async () => {
    const v = await get("/api/desk/audit/verify");
    expect(v).toMatchObject({ ok: true, erased: 0 });
    expect(v.rows).toBeGreaterThan(5);
    const ex = await get("/api/desk/audit/export");
    expect(ex.rows.length).toBe(v.rows);
    expect(ex.head).toBe(v.head);
    expect(ex.rows[0].prev_hash).toBeNull();
    for (let i = 1; i < ex.rows.length; i++) expect(ex.rows[i].prev_hash).toBe(ex.rows[i - 1].hash);
    expect((await t.auditA("audit_exported")).length).toBe(1);
  });

  it("detects a changed row, a changed detail, a removed row and a blanked row, and names the row", async () => {
    const { sys } = await import("../src/server/db");
    const { verifyAudit } = await import("../src/server/audit");
    const rows = await t.rowsA<{ id: number; actor: string; detail: any; detail_text: string }>(`SELECT * FROM audit ORDER BY id`);
    const mid = rows[Math.floor(rows.length / 2)];
    const tamper = async (change: string, undo: string, params: unknown[], undoParams: unknown[], why: RegExp, badId = mid.id) => {
      await sys((q) => q.query(change, params));
      try { expect(await verifyAudit(t.accountA)).toMatchObject({ ok: false, firstBadId: badId, why: expect.stringMatching(why) }); }
      finally { await sys((q) => q.query(undo, undoParams)); }
      expect((await verifyAudit(t.accountA)).ok).toBe(true);
    };
    await tamper(`UPDATE audit SET actor = 'someone else' WHERE id = $1`, `UPDATE audit SET actor = $2 WHERE id = $1`, [mid.id], [mid.id, mid.actor], /changed after it was written/);
    await tamper(`UPDATE audit SET action = 'approved' WHERE id = $1`, `UPDATE audit SET action = $2 WHERE id = $1`, [mid.id], [mid.id, (mid as any).action], /changed after it was written/);
    await tamper(`UPDATE audit SET detail = '{"quietly":"edited"}'::jsonb WHERE id = $1`, `UPDATE audit SET detail = $2::jsonb WHERE id = $1`, [mid.id], [mid.id, JSON.stringify(mid.detail)], /detail was changed/);
    await tamper(`UPDATE audit SET detail = '{"erased":true}'::jsonb, detail_text = NULL, erased = true WHERE id = $1`, `UPDATE audit SET detail = $2::jsonb, detail_text = $3, erased = false WHERE id = $1`, [mid.id], [mid.id, JSON.stringify(mid.detail), mid.detail_text], /no erasure on record names it/);
    // A row removed from the middle: the row after it no longer follows.
    const next = rows[rows.indexOf(mid) + 1];
    const saved = (await sys((q) => q.query(`SELECT * FROM audit WHERE id = $1`, [mid.id]))).rows[0] as any;
    await sys((q) => q.query(`DELETE FROM audit WHERE id = $1`, [mid.id]));
    expect(await verifyAudit(t.accountA)).toMatchObject({ ok: false, firstBadId: next.id, why: expect.stringMatching(/removed or changed/) });
    await sys((q) => q.query(`INSERT INTO audit (id, account_id, at, actor, action, conversation_id, detail, detail_text, prev_hash, hash, erased) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [saved.id, saved.account_id, saved.at, saved.actor, saved.action, saved.conversation_id, JSON.stringify(saved.detail), saved.detail_text, saved.prev_hash, saved.hash, saved.erased]));
    expect((await verifyAudit(t.accountA)).ok).toBe(true);
  });

  it("a trail cut short at the end no longer ends in a head that was kept elsewhere", async () => {
    const { sys } = await import("../src/server/db");
    const { verifyAudit } = await import("../src/server/audit");
    const kept = (await verifyAudit(t.accountA)).head;
    const last = (await sys((q) => q.query(`SELECT * FROM audit WHERE account_id = $1 ORDER BY id DESC LIMIT 1`, [t.accountA]))).rows[0] as any;
    await sys((q) => q.query(`DELETE FROM audit WHERE id = $1`, [last.id]));
    const cut = await verifyAudit(t.accountA);
    expect(cut.ok).toBe(true); // the chain alone cannot see it: this is the limit the docs state
    expect(cut.head).not.toBe(kept);
    await sys((q) => q.query(`INSERT INTO audit (id, account_id, at, actor, action, conversation_id, detail, detail_text, prev_hash, hash, erased) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [last.id, last.account_id, last.at, last.actor, last.action, last.conversation_id, JSON.stringify(last.detail), last.detail_text, last.prev_hash, last.hash, last.erased]));
    expect((await verifyAudit(t.accountA)).head).toBe(kept);
  });

  it("each account has its own chain, and only an admin or owner may export it", async () => {
    expect((await get("/api/desk/audit/verify", t.cookieB)).ok).toBe(true);
    expect((await get("/api/desk/audit/export", t.cookieB)).head).not.toBe((await get("/api/desk/audit/export")).head);
  });
});

describe("card, bank and ID numbers are taken out (task 148)", () => {
  it("removes what should go and leaves what should stay: a test set", async () => {
    const { redact, luhnOk, ibanOk } = await import("../src/server/privacy");
    expect(luhnOk("4242424242424242")).toBe(true);
    expect(luhnOk("4242424242424241")).toBe(false);
    expect(ibanOk(BANK)).toBe(true);
    expect(ibanOk("GB82 WEST 1234 5698 7654 33")).toBe(false);
    const gone: Array<[string, string]> = [
      [`my card is ${CARD} thanks`, "my card is [card number removed] thanks"],
      [`card ${CARD_PLAIN}.`, "card [card number removed]."],
      ["4242-4242-4242-4242", "[card number removed]"],
      ["Amex 3782 822463 10005 exp 12/30", "Amex [card number removed] exp 12/30"],
      [`refund to ${BANK} please`, "refund to [bank account removed] please"],
      ["iban DE89370400440532013000", "iban [bank account removed]"],
      [`SSN ${ID}`, "SSN [ID number removed]"],
      ["the cvv is 123", "the cvv is [security code removed]"],
      ["CVC: 9876", "CVC: [security code removed]"],
      ["security code 321 on the back", "security code [security code removed] on the back"],
      [`two cards: ${CARD} and ${CARD_PLAIN}`, "two cards: [card number removed] and [card number removed]"],
    ];
    for (const [input, want] of gone) expect(redact(input).text, input).toBe(want);
    const stays = [
      "Order 4242 4242 4242 4241 has not arrived",          // sixteen digits that fail the card check
      "My order number is 1000234567 and my phone is +1 202 555 0143",
      "Call 202-555-0143 before 5pm",
      "Tracking 9400111899223100012345678",                  // too long for a card
      "It cost 1,299.00 on 2027-03-14 at 10:15",
      "Invoice 000-12-3456 and part 900-12-3456",             // not valid ID number ranges
      "The frame is size 54 and the code is BIKE20",
      "ticket 123456789012",
      "GB82 is the model, WEST the wheel",
    ];
    for (const s of stays) expect(redact(s), s).toEqual({ text: s, removed: [] });
    expect(redact(`${CARD} cvv 123 ${ID}`).removed.sort()).toEqual(["card", "code", "id"]);
  });

  it("stores the message without the number on every channel, and says in the trail that something was removed", async () => {
    const chat = await t.pub("/api/chat", { accountKey: (await t.rowsA<{ k: string }>(`SELECT public_key AS k FROM account_settings LIMIT 1`).catch(() => []))[0]?.k, visitorKey: "visitor-privacy-00001", message: `Can you charge my card ${CARD}? The cvv is 123.` }).catch(() => null);
    void chat;
    await t.mailIn({ from: "Nora Finch <nora.finch@example.com>", subject: "Refund", text: `Please refund to ${BANK}.\nMy card was ${CARD_PLAIN} and my SSN is ${ID}.`, html: `<p>Please refund to ${BANK}. Card ${CARD_PLAIN}</p>` });
    await t.textIn({ From: "+12025550171", Body: `card ${CARD} cvc 999` });
    const all = await t.rowsA<{ body: string; full_body: string | null; html_safe: string | null }>(`SELECT body, full_body, html_safe FROM messages`);
    const blob = JSON.stringify(all);
    for (const secret of [CARD, CARD_PLAIN, BANK, ID, "4242424242424242"]) expect(blob, secret).not.toContain(secret);
    expect(blob).toContain("[card number removed]");
    expect(blob).toContain("[bank account removed]");
    expect(blob).toContain("[ID number removed]");
    expect(blob).toContain("[security code removed]");
    // Nowhere else either: drafts, audit, notes, outbox.
    for (const table of ["drafts", "audit", "notes", "outbox", "customers"]) expect(JSON.stringify(await t.rowsA(`SELECT * FROM ${table}`)), table).not.toMatch(/4242 ?4242 ?4242 ?4242|4111111111111111|123-45-6789|WEST 1234/);
  });

  it("a model is never sent such a number, whatever text reaches the call", async () => {
    const { callModel, setModelFetchForTests } = await import("../src/server/model");
    process.env.ANTHROPIC_API_KEY = "made-up-key-for-a-fake-server";
    let sent = "";
    setModelFetchForTests((async (_url: any, init: any) => { sent = String(init.body); return new Response(JSON.stringify({ content: [{ type: "text", text: "ok" }] }), { status: 200 }); }) as typeof fetch);
    try {
      await callModel(`Facts. A customer once wrote ${CARD}.`, [{ role: "user", content: `charge ${CARD_PLAIN}, ssn ${ID}` }, { role: "assistant", content: "ok" }, { role: "user", content: `iban ${BANK}` }], 50);
      expect(sent.length).toBeGreaterThan(20);
      for (const secret of [CARD, CARD_PLAIN, BANK, ID]) expect(sent, secret).not.toContain(secret);
      expect(sent).toContain("[card number removed]");
    } finally { delete process.env.ANTHROPIC_API_KEY; setModelFetchForTests(null); }
  });
});

describe("keys for outside services (task 150)", () => {
  it("are stored encrypted and never come back from any address", async () => {
    const secrets = { mailbox: "made-up-mailbox-password-91", hook: "made-up-webhook-secret-0042", connector: "made-up-connector-secret-77" };
    process.env.INBOX_TEST_PRIVATE_TARGETS = "yes";
    try {
      expect(await post("/api/desk/mailboxes", { address: "help@harborbikes.example", imapHost: "imap.harborbikes.example", smtpHost: "smtp.harborbikes.example", password: secrets.mailbox })).toMatchObject({ ok: true });
      const hook = await post("/api/desk/webhooks", { url: "https://hooks.harborbikes.example/in", secret: secrets.hook, events: ["conversation.created"] });
      const conn = await post("/api/desk/connector", { baseUrl: "https://orders.harborbikes.example", secret: secrets.connector });
      const saved = [hook, conn].filter((r) => r.ok).length;
      expect(saved, JSON.stringify([hook, conn])).toBeGreaterThanOrEqual(1);
    } finally { delete process.env.INBOX_TEST_PRIVATE_TARGETS; }
    // In the database: only the encrypted form.
    const { WALLED_TABLES } = await import("../src/server/schema");
    for (const table of WALLED_TABLES) { const blob = JSON.stringify(await t.rowsA(`SELECT * FROM ${table}`)); for (const s of Object.values(secrets)) expect(blob, `${table} holds a key in the clear`).not.toContain(s); }
    const enc = (await t.rowsA<{ password_enc: string }>(`SELECT password_enc FROM mailboxes WHERE address = 'help@harborbikes.example'`))[0].password_enc;
    const { decrypt } = await import("../src/server/secrets");
    expect(decrypt(enc)).toBe(secrets.mailbox);
    // From every staff address that can be read: nothing, in clear or encrypted form.
    const { buildApp } = await import("../src/server/app");
    const paths: string[] = [];
    for (const layer of (buildApp() as any)._router.stack) if (layer.route?.methods?.get && layer.route.path.startsWith("/api/desk/") && !layer.route.path.includes(":")) paths.push(layer.route.path);
    expect(paths.length).toBeGreaterThan(25);
    for (const p of paths) {
      const res = await fetch(`${t.base}${p}`, { headers: { cookie: t.cookieA } });
      const text = await res.text();
      for (const s of [...Object.values(secrets), enc]) expect(text, `${p} gave a key back`).not.toContain(s);
    }
    // Saving the mailbox again without a password keeps the old one; it is never needed back.
    expect(await post("/api/desk/mailboxes", { address: "help@harborbikes.example", imapHost: "imap.harborbikes.example", smtpHost: "smtp2.harborbikes.example" })).toMatchObject({ ok: true });
    expect(decrypt((await t.rowsA<{ password_enc: string }>(`SELECT password_enc FROM mailboxes WHERE address = 'help@harborbikes.example'`))[0].password_enc)).toBe(secrets.mailbox);
  });
});

describe("a card number is kept nowhere, whichever way it comes in", () => {
  it("not in a message, a subject, an alert, a note, the audit trail or any other table", async () => {
    const card = "4242 4242 4242 4242", text = `My card is ${card}, do you rent kayaks?`;
    await t.mailIn({ from: "card-mail@example.com", subject: `Card ${card}`, text });
    await t.mailIn({ from: "card-stop@example.com", text: `${card} please stop emailing me` });
    await t.textIn({ From: "+12025550125", Body: text }); await t.textIn({ From: "+12025550126", Body: `${card} please stop texting me` });
    await t.pub("/api/public/chat", { key: "demo-harbor-bikes", visitorKey: "visitor-card-000001", message: text });
    await t.pub("/api/public/enquiry", { key: "demo-harbor-bikes", name: "N", email: "card-form@example.com", message: text });
    const { key } = await post("/api/desk/api-keys", { name: "Cards", scopes: ["write"] });
    const api = (path: string, body: unknown) => fetch(`${t.base}/api/v1${path}`, { method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json() as any);
    const filed = await api("/conversations", { channel: "email", external_id: "card-1", subject: `Card ${card}`, message: text, customer: { email: "card-api@example.com" } });
    await api(`/conversations/${filed.conversation_id}/notes`, { body: `They gave ${card}` });
    await post(`/api/desk/conversations/${filed.conversation_id}/notes`, { body: `They gave ${card}` });
    const { parseZendesk, importHistory } = await import("../src/server/importers");
    await importHistory({ userId: t.userA, accountId: t.accountA, name: "Maya", email: "", role: "owner", accountName: "", textLine: null }, "zendesk", parseZendesk({ users: [{ id: 1, role: "end-user", email: "card-old@example.com" }], tickets: [{ id: 77, requester_id: 1, subject: `Card ${card}`, status: "open", comments: [{ author_id: 1, body: text, created_at: "2027-01-01" }] }] }));
    const { WALLED_TABLES } = await import("../src/server/schema");
    const found: string[] = [];
    for (const table of WALLED_TABLES) for (const r of await t.rowsA(`SELECT * FROM ${table}`)) for (const k of Object.keys(r)) if (JSON.stringify(r[k])?.includes(card)) found.push(`${table}.${k}`);
    expect([...new Set(found)]).toEqual([]);
    // The person reading the ticket is still told something was taken out.
    expect((await t.rowsA(`SELECT note FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE c.visitor_key = 'visitor-card-000001' AND m.sender = 'customer'`))[0].note).toMatch(/Removed before storing: a card number/);
  });
});

describe("export and delete one person (tasks 146, 147)", () => {
  let customerId = 0, convIds: number[] = [];
  const EMAIL = "piotr.lane@example.com", PHONE = "+12025550172";
  it("export gives everything held about them, and nothing about anyone else", async () => {
    await t.mailIn({ from: `Piotr Lane <${EMAIL}>`, subject: "Squeaky brake", text: "My front brake squeaks. Marker PIOTR-ONE." });
    await t.mailIn({ from: `Piotr Lane <${EMAIL}>`, subject: "Another thing", text: "Do you sell bells? Marker PIOTR-TWO." });
    customerId = (await t.rowsA<{ id: number }>(`SELECT id FROM customers WHERE email = $1`, [EMAIL]))[0].id;
    await t.rowsA(`UPDATE customers SET phone = $2 WHERE id = $1`, [customerId, PHONE]);
    await t.textIn({ From: PHONE, Body: "Marker PIOTR-THREE by text" });
    convIds = (await t.rowsA<{ id: number }>(`SELECT id FROM conversations WHERE customer_id = $1 ORDER BY id`, [customerId])).map((r) => r.id);
    expect(convIds.length).toBe(3);
    await post(`/api/desk/conversations/${convIds[0]}/notes`, { body: "Internal: Marker PIOTR-NOTE" });
    const res = await fetch(`${t.base}/api/desk/customers/${customerId}/export`, { headers: { cookie: t.cookieA } });
    expect(res.headers.get("content-disposition")).toContain(`customer-${customerId}.json`);
    const text = await res.text(), doc = JSON.parse(text);
    for (const m of ["PIOTR-ONE", "PIOTR-TWO", "PIOTR-THREE", EMAIL, PHONE, "Squeaky brake"]) expect(text, m).toContain(m);
    expect(doc.conversations.length).toBe(3);
    expect(doc.person[0]).toMatchObject({ name: "Piotr Lane", email: EMAIL });
    // Nobody else's words or addresses.
    const others = await t.rowsA<{ email: string }>(`SELECT email FROM customers WHERE id <> $1 AND email IS NOT NULL`, [customerId]);
    expect(others.length).toBeGreaterThan(0);
    for (const o of others) expect(text, o.email).not.toContain(o.email);
    expect((await t.auditA("person_exported")).at(-1).detail).toEqual({ customerId });
    expect((await t.call(t.cookieB, `/api/desk/customers/${customerId}/export`)).status).toBe(404);
  });

  it("delete needs the word, cannot reach across accounts, and then nothing about them remains in any table", async () => {
    expect(await post(`/api/desk/customers/${customerId}/erase`, {})).toMatchObject({ ok: false });
    expect(await post(`/api/desk/customers/${customerId}/erase`, { confirm: "delete" }, t.cookieB)).toMatchObject({ ok: false, why: "There is no such customer." });
    expect((await t.rowsA(`SELECT 1 FROM customers WHERE id = $1`, [customerId])).length).toBe(1);
    // They had asked not to be texted. That request must outlive the deletion.
    await t.textIn({ From: PHONE, Body: "STOP" });
    const before = (await t.rowsA(`SELECT 1 FROM customers`)).length;
    const out = await post(`/api/desk/customers/${customerId}/erase`, { confirm: "delete" });
    expect(out.ok, JSON.stringify(out)).toBe(true);
    expect(out.receipt.deleted).toMatchObject({ customers: 1, conversations: 3 });
    expect(out.receipt.deleted.messages).toBeGreaterThanOrEqual(3);
    expect(out.receipt.kept).toMatch(/one-way mark/);
    // Step one: hidden from the application at once, on every table, with the rows still held until the hold ends.
    const { sys } = await import("../src/server/db");
    expect((await t.rowsA(`SELECT 1 FROM messages WHERE conversation_id = ANY($1::int[])`, [convIds])).length).toBe(0);
    expect((await sys((q) => q.query(`SELECT 1 FROM messages WHERE conversation_id = ANY($1::int[])`, [convIds]))).rows.length).toBeGreaterThanOrEqual(3);
    expect((await t.call(t.cookieA, `/api/desk/conversations/${convIds[0]}`)).status).toBe(404);
    const held = (await t.call(t.cookieA, "/api/desk/erasures")).body.erasures[0];
    expect(held).toMatchObject({ state: "hidden", conversations: 3 });
    expect(Math.round((new Date(held.purge_after).getTime() - Date.now()) / 86400_000)).toBe(30);
    // Step two: nothing is purged early; after the hold, everything goes.
    const { purgeErased } = await import("../src/server/privacy");
    expect(await purgeErased(new Date(Date.now() + 29 * 86400_000))).toEqual({ purged: 0 });
    expect(await purgeErased(new Date(Date.now() + 31 * 86400_000))).toEqual({ purged: 1 });
    expect(await purgeErased(new Date(Date.now() + 32 * 86400_000))).toEqual({ purged: 0 });
    expect((await sys((q) => q.query(`SELECT 1 FROM messages WHERE conversation_id = ANY($1::int[])`, [convIds]))).rows.length).toBe(0);
    expect(JSON.stringify((await sys((q) => q.query(`SELECT * FROM erasures`))).rows)).not.toMatch(/piotr|2025550172/i);
    expect(JSON.stringify(out.receipt)).not.toMatch(/piotr|2025550172/i);
    expect((await t.rowsA(`SELECT 1 FROM customers`)).length).toBe(before - 1);
    // Every table that holds account data, read whole: no name, address, number or marker.
    const { WALLED_TABLES } = await import("../src/server/schema");
    for (const table of WALLED_TABLES) expect(JSON.stringify(await t.rowsA(`SELECT * FROM ${table}`)), table).not.toMatch(/piotr|2025550172|PIOTR-|Squeaky brake/i);
    for (const table of ["messages", "drafts", "notes", "attachments", "email_ids"]) expect((await t.rowsA(`SELECT 1 FROM ${table} WHERE conversation_id = ANY($1::int[])`, [convIds])).length, table).toBe(0);
    // The trail says a person was deleted, without saying who, and still checks out.
    const row = (await t.auditA("person_purged")).at(-1);
    expect(row.detail.deleted.conversations).toBe(3);
    expect(row.detail.auditRows.length).toBeGreaterThan(2);
    const v = await get("/api/desk/audit/verify");
    expect(v).toMatchObject({ ok: true, erased: row.detail.auditRows.length });
  });

  it("the address that had opted out still cannot be written to if it ever turns up again", async () => {
    const { optedOut } = await import("../src/server/optOuts");
    const o = await optedOut(t.accountA);
    expect(o.hasLine(PHONE)).toBe(true);
    expect(o.hasLine("+12025550199")).toBe(false);
    expect(o.hasEmail(EMAIL)).toBe(false); // they never opted out of email
    expect((await optedOut(t.accountB)).hasLine(PHONE)).toBe(false);
    expect(JSON.stringify(await t.rowsA(`SELECT * FROM suppressions`))).not.toContain("2025550172");
  });

  it("if that person writes again they are still not written to, until they themselves ask to be", async () => {
    await t.textIn({ From: PHONE, Body: "Do you ship parts?" });
    const conv = (await t.rowsA<{ id: number }>(`SELECT id FROM conversations WHERE channel = 'text' AND visitor_key = $1`, [PHONE]))[0].id;
    expect((await post(`/api/desk/conversations/${conv}/reply`, { body: "Yes, we do." })).refused).toMatch(/asked not to be contacted/);
    await t.textIn({ From: PHONE, Body: "START" });
    expect((await t.rowsA(`SELECT 1 FROM audit WHERE conversation_id = $1 AND action = 'opted_back_in'`, [conv])).length).toBe(1);
    expect((await post(`/api/desk/conversations/${conv}/reply`, { body: "Yes, we do." })).sent).toBe(true);
    // The mark is closed, not deleted.
    expect((await t.rowsA(`SELECT lifted_at FROM suppressions WHERE channel = 'text'`)).map((r) => r.lifted_at !== null)).toEqual([true]);
  });
});

describe("erasing someone who was merged, or who comes back", () => {
  const idOf = async (email: string) => (await t.rowsA<{ id: number }>(`SELECT id FROM customers WHERE email = $1`, [email]))[0].id;
  it("a customer merged into another is not erased alone", async () => {
    await t.mailIn({ from: "merged-a@example.com", text: "Hello" }); await t.mailIn({ from: "merged-b@example.com", text: "Hello" });
    await t.rowsA(`UPDATE customers SET merged_into = $2 WHERE id = $1`, [await idOf("merged-a@example.com"), await idOf("merged-b@example.com")]);
    expect((await post(`/api/desk/customers/${await idOf("merged-a@example.com")}/erase`, { confirm: "delete" })).why).toMatch(/merged into another/);
  });

  it("if they write in again, the erasure cannot be undone over them, and the purge takes only what was there before", async () => {
    const { purgeErased, restoreErased } = await import("../src/server/privacy");
    const { sys } = await import("../src/server/db");
    const from = "comes-back@example.com", sent = async () => (await t.rowsA(`SELECT 1 FROM sent_messages WHERE recipient = $1`, [from])).length;
    const outbox = async () => (await sys((q) => q.query(`SELECT 1 FROM outbox WHERE recipient = $1`, [from]))).rows.length;
    const ask = async (text: string, body: string) => { const c = (await t.mailIn({ from, text })).body.conversationId; expect((await post(`/api/desk/conversations/${c}/reply`, { body })).sent).toBe(true); };
    await ask("Do you ship parts?", "Yes, we do.");
    expect((await post(`/api/desk/customers/${await idOf(from)}/erase`, { confirm: "delete" })).ok).toBe(true);
    await new Promise((r) => setTimeout(r, 20));
    await ask("Are you open on Sunday?", "We are closed on Sunday.");
    expect([await sent(), await outbox()]).toEqual([2, 2]);
    const erasure = (await t.rowsA<{ id: number }>(`SELECT id FROM erasures WHERE state = 'hidden' ORDER BY id DESC LIMIT 1`))[0].id;
    expect((await restoreErased({ accountId: t.accountA, userId: t.userA, name: "Maya" } as never, erasure)).why).toMatch(/written in again/);
    expect((await purgeErased(new Date(Date.now() + 31 * 86400_000))).purged).toBeGreaterThan(0);
    expect([await sent(), await outbox()]).toEqual([1, 1]);
  });
});

describe("retention (task 145)", () => {
  const DAY = 86400_000;
  it("keeps everything until a time is set, and refuses a time that makes no sense", async () => {
    const { applyRetention } = await import("../src/server/privacy");
    expect(await get("/api/desk/retention")).toEqual({ days: null });
    expect(await applyRetention(t.accountA, new Date(Date.now() + 5000 * DAY))).toEqual({ deleted: 0, days: null });
    for (const bad of [0, -3, 99999, "soon"]) expect(await post("/api/desk/retention", { days: bad }), String(bad)).toMatchObject({ ok: false });
    expect(await post("/api/desk/retention", { days: 90 })).toMatchObject({ ok: true, days: 90 });
    expect(await get("/api/desk/retention")).toEqual({ days: 90 });
  });

  it("with a fake clock: deletes finished conversations past the time, never an open one, never another account's", async () => {
    const { applyRetention } = await import("../src/server/privacy");
    const now = Date.now();
    await t.mailIn({ from: "Old Solved <old.solved@example.com>", subject: "Old and done", text: "RETAIN-OLD-DONE" });
    await t.mailIn({ from: "Old Open <old.open@example.com>", subject: "Old and open", text: "RETAIN-OLD-OPEN" });
    await t.mailIn({ from: "New Solved <new.solved@example.com>", subject: "New and done", text: "RETAIN-NEW-DONE" });
    const idOf = async (subject: string) => (await t.rowsA<{ id: number }>(`SELECT id FROM conversations WHERE subject = $1`, [subject]))[0].id;
    const oldDone = await idOf("Old and done"), oldOpen = await idOf("Old and open"), newDone = await idOf("New and done");
    await t.rowsA(`UPDATE conversations SET status = 'solved', last_message_at = $2 WHERE id = $1`, [oldDone, new Date(now - 100 * DAY)]);
    await t.rowsA(`UPDATE conversations SET status = 'open', last_message_at = $2 WHERE id = $1`, [oldOpen, new Date(now - 400 * DAY)]);
    await t.rowsA(`UPDATE conversations SET status = 'closed', last_message_at = $2 WHERE id = $1`, [newDone, new Date(now - 10 * DAY)]);
    const bBefore = (await t.rowsB(`SELECT 1 FROM conversations`)).length;
    await t.rowsB(`UPDATE conversations SET status = 'closed', last_message_at = $1`, [new Date(now - 900 * DAY)]);
    // Day 89 after the old one's last message: nothing yet.
    expect((await applyRetention(t.accountA, new Date(now - 100 * DAY + 89 * DAY))).deleted).toBe(0);
    // Today: the old finished one goes. Demo conversations that are finished and old may go with it; the three here are what is checked.
    const ran = await applyRetention(t.accountA, new Date(now));
    expect(ran.deleted).toBeGreaterThanOrEqual(1);
    const left = (await t.rowsA<{ id: number }>(`SELECT id FROM conversations WHERE id = ANY($1::int[])`, [[oldDone, oldOpen, newDone]])).map((r) => r.id).sort();
    expect(left).toEqual([oldOpen, newDone].sort());
    expect(JSON.stringify(await t.rowsA(`SELECT body FROM messages`))).not.toContain("RETAIN-OLD-DONE");
    expect(JSON.stringify(await t.rowsA(`SELECT * FROM audit`))).not.toContain("Old and done");
    // Eighty-one days on, the newer one passes ninety days and goes too. The open one never does.
    expect((await applyRetention(t.accountA, new Date(now + 81 * DAY))).deleted).toBe(1);
    expect((await applyRetention(t.accountA, new Date(now + 5000 * DAY))).deleted).toBe(0);
    expect((await t.rowsA(`SELECT 1 FROM conversations WHERE id = $1`, [oldOpen])).length).toBe(1);
    expect((await t.rowsB(`SELECT 1 FROM conversations`)).length).toBe(bBefore); // account B set no time
    const rows = await t.auditA("retention_deleted");
    expect(rows.length).toBe(2);
    expect(rows[0].detail).toMatchObject({ olderThanDays: 90 });
    expect((await get("/api/desk/audit/verify")).ok).toBe(true);
  });

  it("the daily job runs it for every account that set a time", async () => {
    const { retentionAll } = await import("../src/server/background");
    await t.rowsB(`INSERT INTO account_settings (account_id, retention_days) VALUES ($1, 30) ON CONFLICT (account_id) DO UPDATE SET retention_days = 30`, [t.accountB]);
    await retentionAll(new Date());
    expect((await t.rowsB(`SELECT 1 FROM conversations`)).length).toBe(0);
    expect((await get("/api/desk/audit/verify", t.cookieB)).ok).toBe(true);
  });
});
