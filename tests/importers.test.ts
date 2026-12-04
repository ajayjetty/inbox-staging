import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { boot, type Booted } from "./helper";

let t: Booted;
beforeAll(async () => { t = await boot(); });
afterAll(async () => { await t.stop(); });
const file = (name: string) => readFileSync(`examples/import/${name}`, "utf8");
const run = (source: string, content: string, extra: Record<string, unknown> = {}, cookie = t.cookieA) => t.call(cookie, "/api/desk/import", { source, content, ...extra }).then((r) => r.body);
const ticket = async (source: string, subject: string) => (await t.rowsA<any>(`SELECT * FROM conversations WHERE imported_from = $1 AND subject = $2`, [source, subject]))[0];
const thread = async (id: number) => (await t.rowsA<any>(`SELECT sender, body, note, created_at FROM messages WHERE conversation_id = $1 ORDER BY created_at, id`, [id]));
const notesOf = async (id: number) => (await t.rowsA<any>(`SELECT author, body FROM notes WHERE conversation_id = $1 ORDER BY id`, [id]));
const quiet = async () => ({ drafts: (await t.rowsA(`SELECT 1 FROM drafts`)).length, alerts: (await t.rowsA(`SELECT 1 FROM alerts`)).length, outbox: (await t.rowsA(`SELECT 1 FROM outbox`)).length, sent: (await t.rowsA(`SELECT 1 FROM sent_messages`)).length, webhooks: (await t.rowsA(`SELECT 1 FROM webhook_log`).catch(() => [])).length });

describe("importing history sends nothing and starts nothing", () => {
  it("a look first: a dry run says what would come in and writes nothing", async () => {
    const before = (await t.rowsA(`SELECT 1 FROM conversations`)).length;
    expect(await run("zendesk", file("zendesk.json"), { dryRun: true })).toMatchObject({ ok: true, dryRun: true, tickets: 4, messages: 8, notes: 1 });
    expect((await t.rowsA(`SELECT 1 FROM conversations`)).length).toBe(before);
    expect(await run("somewhere", "{}")).toMatchObject({ ok: false });
    expect(await run("zendesk", "not json")).toMatchObject({ ok: false, why: "The file is not valid JSON." });
    expect(await run("zendesk", "{}")).toMatchObject({ ok: false });
    expect(await run("zendesk", "")).toMatchObject({ ok: false, why: "Choose a file." });
  });

  it("the Zendesk shape (task 163): tickets, who said what, private comments as notes, tags, dates, and a card number removed", async () => {
    const before = await quiet();
    const out = await run("zendesk", file("zendesk.json"));
    expect(out).toMatchObject({ ok: true, tickets: 4, messages: 8, notes: 1, customers: 2, alreadyThere: 0 });
    expect(out.problems.join(" ")).toMatch(/zendesk 304: no email or phone/);
    const dented = await ticket("zendesk", "Kettle arrived with a dented lid");
    expect(dented).toMatchObject({ status: "solved", channel: "email", visitor_email: "greta.lindqvist@example.com", visitor_name: "Greta Lindqvist" });
    expect(new Date(dented.created_at).toISOString()).toBe("2027-03-02T09:14:00.000Z");
    expect(new Date(dented.last_message_at).toISOString()).toBe("2027-03-04T16:40:00.000Z");
    expect(new Date(dented.solved_at).toISOString()).toBe("2027-03-04T16:40:00.000Z");
    const m = await thread(dented.id);
    expect(m.map((x) => x.sender)).toEqual(["customer", "person", "customer"]);
    expect(m[1].body).toBe("Hello Greta,\n\nSorry about that. A new lid is on its way and should reach you by Friday. Keep the kettle.");
    expect(m[1].note).toBe("Imported from zendesk. Written by Callum (support).");
    expect(await notesOf(dented.id)).toEqual([{ author: "Imported from zendesk: Callum (support)", body: "Checked the photo. Lid only. Sending a replacement lid, no return needed." }]);
    expect((await t.rowsA<{ tag: string }>(`SELECT tag FROM conversation_tags WHERE conversation_id = $1 ORDER BY tag`, [dented.id])).map((r) => r.tag)).toEqual(["damage", "replacement-sent"]);
    // The description is the first message even when the comment list leaves it out.
    const canada = await ticket("zendesk", "Do you ship to Canada?");
    expect(canada.status).toBe("waiting_customer");
    expect((await thread(canada.id)).map((x) => [x.sender, x.body.slice(0, 12)])).toEqual([["customer", "Hi, do you s"], ["person", "Hello Omar, "]]);
    const card = await thread((await ticket("zendesk", "Card on file")).id);
    expect(card[0].body).toBe("Please update my card to [card number removed], thanks.");
    const walkIn = await ticket("zendesk", "Walk-in question");
    expect(walkIn).toMatchObject({ status: "open", customer_id: null });
    // Nothing was drafted, alerted, queued or sent.
    expect(await quiet()).toEqual(before);
  });

  it("a message with no date is left out and said, not dropped in silence", async () => {
    const { parseZendesk } = await import("../src/server/importers");
    const out = parseZendesk({ users: [{ id: 1, role: "end-user", email: "a@example.com" }], tickets: [{ id: 9, requester_id: 1, status: "open", comments: [{ author_id: 1, body: "first", created_at: "2027-01-01" }, { author_id: 1, body: "no date" }] }] });
    expect(out.tickets[0].messages.length).toBe(1);
    expect(out.problems).toEqual(["zendesk 9: 1 message has no date and was left out"]);
  });

  it("running the same file again files nothing", async () => {
    const before = (await t.rowsA(`SELECT 1 FROM messages`)).length;
    expect(await run("zendesk", file("zendesk.json"))).toMatchObject({ ok: true, tickets: 0, messages: 0, alreadyThere: 4 });
    expect((await t.rowsA(`SELECT 1 FROM messages`)).length).toBe(before);
  });

  it("the Intercom shape (task 164): the first message, replies, notes; formatting turned to plain text; non-messages left out", async () => {
    const before = await quiet();
    const out = await run("intercom", file("intercom.json"));
    expect(out).toMatchObject({ ok: true, tickets: 2, messages: 4, notes: 1 });
    expect(out.problems.join(" ")).toMatch(/intercom 7713: no messages/);
    const billing = (await t.rowsA<any>(`SELECT * FROM conversations WHERE imported_from = 'intercom' AND visitor_email = 'bea.novak@example.com'`))[0];
    expect(billing).toMatchObject({ status: "closed", visitor_name: "Bea Novak", subject: null });
    const m = await thread(billing.id);
    expect(m.map((x) => [x.sender, x.body])).toEqual([
      ["customer", "Hi, I was charged twice for my plan this month."],
      ["person", "Hello Bea, you are right. I have refunded the second charge. It takes 3 to 5 working days to show."],
      ["customer", "Great, thanks"],
    ]);
    expect(new Date(m[0].created_at).getTime()).toBe(1804060800 * 1000);
    expect((await notesOf(billing.id))[0].body).toBe("Second charge was a retry. Refund raised.");
    expect((await t.rowsA<{ tag: string }>(`SELECT tag FROM conversation_tags WHERE conversation_id = $1`, [billing.id])).map((r) => r.tag)).toEqual(["billing"]);
    expect(await ticket("intercom", "Export my data")).toMatchObject({ status: "open", visitor_email: "sol.ibarra@example.net" });
    expect(await quiet()).toEqual(before);
  });

  it("the Chatwoot shape (task 165): incoming and outgoing, private as notes, activity lines left out, a phone-only contact", async () => {
    const before = await quiet();
    expect(await run("chatwoot", file("chatwoot.json"))).toMatchObject({ ok: true, tickets: 2, messages: 3, notes: 1 });
    const parcel = (await t.rowsA<any>(`SELECT * FROM conversations WHERE imported_from = 'chatwoot' AND visitor_email = 'hana.sato@example.com'`))[0];
    expect(parcel).toMatchObject({ status: "solved", channel: "email", visitor_phone: "+12025550182" });
    expect((await thread(parcel.id)).map((x) => x.sender)).toEqual(["customer", "person"]);
    expect(JSON.stringify(await thread(parcel.id))).not.toContain("was assigned");
    expect((await notesOf(parcel.id))[0]).toMatchObject({ author: "Imported from chatwoot: Rui" });
    expect((await t.rowsA<{ tag: string }>(`SELECT tag FROM conversation_tags WHERE conversation_id = $1 ORDER BY tag`, [parcel.id])).map((r) => r.tag)).toEqual(["delivery", "vip"]);
    const textOnly = (await t.rowsA<any>(`SELECT * FROM conversations WHERE imported_from = 'chatwoot' AND visitor_phone = '+12025550183'`))[0];
    expect(textOnly).toMatchObject({ status: "open", channel: "text" });
    // The list form the Chatwoot API returns is read too.
    const { parseChatwoot } = await import("../src/server/importers");
    expect(parseChatwoot({ data: { payload: JSON.parse(file("chatwoot.json")).conversations } }).tickets.length).toBe(2);
    expect(await quiet()).toEqual(before);
  });

  it("a mailbox file (task 166): threads by headers, then by subject; the team's own mail is the team's; quoted From lines survive", async () => {
    const before = await quiet();
    const out = await run("mbox", file("sample.mbox"), { ownAddresses: ["help@kettleworks.example"] });
    expect(out).toMatchObject({ ok: true, tickets: 2, messages: 5, notes: 0 });
    const descale = await ticket("mbox", "Descaling the kettle");
    expect(descale).toMatchObject({ status: "closed", visitor_email: "greta.lindqvist@example.com" });
    const m = await thread(descale.id);
    expect(m.map((x) => x.sender)).toEqual(["customer", "person", "customer"]);
    expect(m[0].body).toBe("How often should I descale it?\n\nFrom the manual I could not tell.\nFrom what I read online, monthly?");
    // Greta already existed from the Zendesk import: one customer, now with history from both.
    expect((await t.rowsA(`SELECT 1 FROM customers WHERE email = 'greta.lindqvist@example.com'`)).length).toBe(1);
    expect(descale.customer_id).toBe((await ticket("zendesk", "Kettle arrived with a dented lid")).customer_id);
    const filter = await thread((await ticket("mbox", "Spare filter")).id);
    expect(filter.map((x) => x.body)).toEqual(["Do you sell a spare filter for the 1.7 litre model?", "Any news on the filter? (My mail program dropped the reply headers.)"]);
    // Without saying which addresses are yours, everything is filed as from customers, and the result says so.
    const { parseMbox } = await import("../src/server/importers");
    const blind = await parseMbox(file("sample.mbox"));
    expect(blind.tickets.flatMap((x) => x.messages).every((x) => x.from === "customer")).toBe(true);
    expect(blind.problems.join(" ")).toMatch(/no addresses of your own/);
    expect(await quiet()).toEqual(before);
  });

  it("imported open tickets do not set off reply-time warnings, and a new message from the same customer is live as usual", async () => {
    await t.call(t.cookieA, "/api/desk/settings", { firstReplyMinutes: 30, resolveMinutes: 600, escalateAfterMinutes: 60 });
    const { runTimers } = await import("../src/server/targets");
    const alertsBefore = (await t.rowsA(`SELECT 1 FROM alerts`)).length;
    const open = await t.rowsA<any>(`SELECT id, warned_for, missed_for, warned_resolve, missed_resolve, escalated_for FROM conversations WHERE imported_from IS NOT NULL AND status = 'open'`);
    expect(open.length).toBe(3);
    for (const c of open) { const last = (await t.rowsA<{ id: number }>(`SELECT max(id) AS id FROM messages WHERE conversation_id = $1 AND sender = 'customer'`, [c.id]))[0].id; expect([c.warned_for, c.missed_for, c.escalated_for]).toEqual([c.id, c.id, last]); }
    // Run the timers a year on: every target on an imported open ticket is long past, and still nothing fires for them.
    const fired = await runTimers(t.accountA, new Date(Date.now() + 365 * 86400_000));
    const ids = open.map((c) => c.id);
    expect([...fired.warned, ...fired.missed, ...fired.escalated].filter((id) => ids.includes(id))).toEqual([]);
    expect((await t.rowsA(`SELECT 1 FROM alerts WHERE conversation_id = ANY($1::int[])`, [ids])).length).toBe(0);
    expect((await t.rowsA(`SELECT 1 FROM alerts`)).length).toBeGreaterThanOrEqual(alertsBefore);
    // Greta writes in for real: a live conversation with a draft, tied to the same customer as her history.
    await t.mailIn({ from: "Greta Lindqvist <greta.lindqvist@example.com>", subject: "Another question", text: "How long is the warranty on a frame?" });
    const live = (await t.rowsA<any>(`SELECT * FROM conversations WHERE visitor_email = 'greta.lindqvist@example.com' AND imported_from IS NULL`))[0];
    expect(live.customer_id).toBe((await ticket("zendesk", "Kettle arrived with a dented lid")).customer_id);
    expect(await t.waitingDraft(live.id)).toBeTruthy();
    const page = (await t.call(t.cookieA, `/api/desk/customers/${live.customer_id}`)).body;
    expect(page.conversations.length).toBe(3);
  });

  it("the command reads a file and, with --dry-run, writes nothing", async () => {
    const { execFile } = await import("node:child_process");
    const path = await import("node:path");
    const { mkdtempSync, rmSync } = await import("node:fs");
    const dir = mkdtempSync(path.join((await import("node:os")).tmpdir(), "inbox-import-"));
    const go = (args: string[], env: Record<string, string>) => new Promise<{ code: number; out: string }>((resolve) => execFile(path.resolve("node_modules/.bin/tsx"), ["scripts/import.mts", ...args], { env: { PATH: process.env.PATH ?? "", INBOX_SECRET: "made-up-secret-for-test", ...env }, timeout: 60_000 }, (err, stdout, stderr) => resolve({ code: err ? 1 : 0, out: stdout + stderr })));
    try {
      const dry = await go(["mbox", "examples/import/sample.mbox", "nobody@example.com", "--dry-run", "--own", "help@kettleworks.example"], { INBOX_DATA_DIR: dir });
      expect(dry.code, dry.out).toBe(0);
      expect(dry.out).toMatch(/Read 2 ticket\(s\) with 5 message\(s\) and 0 internal note\(s\)/);
      expect(dry.out).toMatch(/Dry run: nothing was written/);
      expect((await go(["zendesk", "examples/import/zendesk.json", "nobody@example.com"], { INBOX_DATA_DIR: dir })).out).toMatch(/Nobody with the email/);
      expect((await go(["freshdesk", "x.json", "a@b.example"], { INBOX_DATA_DIR: dir })).out).toMatch(/Usage:/);
      expect((await go(["zendesk", "examples/import/zendesk.json", "a@b.example"], {})).out).toMatch(/Set INBOX_DATA_DIR/);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }, 240_000);

  it("is written down once per run, stays inside the account, and needs an admin", async () => {
    const rows = await t.auditA("history_imported");
    expect(rows.map((r) => r.detail.source)).toEqual(["zendesk", "zendesk", "intercom", "chatwoot", "mbox"]);
    expect(rows[0].detail).toMatchObject({ tickets: 4, messages: 8, notes: 1, alreadyThere: 0 });
    expect((await t.rowsB(`SELECT 1 FROM conversations WHERE imported_from IS NOT NULL`)).length).toBe(0);
    expect((await t.call(t.cookieA, "/api/desk/audit/verify")).body.ok).toBe(true);
    // The other account can import the same file: ids from another desk do not collide across accounts.
    expect(await run("chatwoot", file("chatwoot.json"), {}, t.cookieB)).toMatchObject({ ok: true, tickets: 2 });
    const { refusal } = await import("../src/server/roles");
    expect(refusal("agent", "POST", "/import")).toBeTruthy();
    expect(refusal("admin", "POST", "/import")).toBeNull();
    // Reports still add up with history in them.
    expect((await t.call(t.cookieA, "/api/desk/reports?from=2027-01-01&to=2027-12-31")).status).toBe(200);
  });
});
