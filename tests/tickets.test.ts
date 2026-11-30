import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { boot, type Booted } from "./helper";

let t: Booted;
let leo = 0, cookieLeo = "";
beforeAll(async () => {
  t = await boot();
  const { sys } = await import("../src/server/db");
  leo = (await sys((q) => q.query<{ id: number }>(`SELECT id FROM users WHERE email = $1`, [t.DEMO.a.second.email]))).rows[0].id;
  const res = await fetch(`${t.base}/api/login`, { method: "POST", headers: { "content-type": "application/json", "x-inbox": "1" }, body: JSON.stringify(t.DEMO.a.second) });
  cookieLeo = (res.headers.get("set-cookie") ?? "").split(";")[0];
});
afterAll(async () => { await t.stop(); });

const newTicket = async (from: string, text = "Can I return an unused item?") => (await t.mailIn({ from, text })).body.conversationId as number;
const statusOf = async (id: number) => (await t.rowsA(`SELECT status FROM conversations WHERE id = $1`, [id]))[0].status;
const list = async (cookie: string, query = "") => ((await t.call(cookie, `/api/desk/conversations${query}`)).body.conversations as Array<any>);

describe("ticket status (task 25)", () => {
  it("the allowed moves: anything but closed may move anywhere; closed can only be reopened; no move to the same state", async () => {
    const { canMove, STATUSES } = await import("../src/server/tickets");
    for (const from of STATUSES) for (const to of STATUSES) {
      const want = from !== to && (from !== "closed" || to === "open");
      expect(canMove(from, to), `${from} -> ${to}`).toBe(want);
    }
  });

  it("a new ticket is open; a sent reply makes it waiting on customer; the customer's answer makes it waiting on us", async () => {
    const id = await newTicket("t25a@example.com");
    expect(await statusOf(id)).toBe("open");
    await t.call(t.cookieA, `/api/desk/conversations/${id}/reply`, { body: "Yes, within 30 days." });
    expect(await statusOf(id)).toBe("waiting_customer");
    await t.mailIn({ from: "t25a@example.com", text: "Thanks. Where do I bring it?" });
    expect(await statusOf(id)).toBe("waiting_us");
  });

  it("a person can solve and close; a closed ticket refuses every move but reopen; each move is in the audit trail", async () => {
    const id = await newTicket("t25b@example.com");
    expect((await t.call(t.cookieA, `/api/desk/conversations/${id}/status`, { status: "solved" })).body.ok).toBe(true);
    expect((await t.call(t.cookieA, `/api/desk/conversations/${id}/status`, { status: "solved" })).body.ok).toBe(false);
    expect((await t.call(t.cookieA, `/api/desk/conversations/${id}/status`, { status: "closed" })).body.ok).toBe(true);
    for (const to of ["solved", "waiting_us", "waiting_customer"]) expect((await t.call(t.cookieA, `/api/desk/conversations/${id}/status`, { status: to })).body, to).toMatchObject({ ok: false, why: "A closed ticket can only be reopened." });
    expect((await t.call(t.cookieA, `/api/desk/conversations/${id}/status`, { status: "nonsense" })).body.ok).toBe(false);
    expect((await t.call(t.cookieA, `/api/desk/conversations/${id}/status`, { status: "open" })).body.ok).toBe(true);
    const moves = (await t.rowsA(`SELECT detail FROM audit WHERE conversation_id = $1 AND action = 'status_changed' ORDER BY id`, [id])).map((r) => `${r.detail.from}>${r.detail.to}`);
    expect(moves).toEqual(["open>solved", "solved>closed", "closed>open"]);
  });

  it("reopen on reply (task 34): a solved or closed ticket comes back to us when the customer writes again", async () => {
    for (const end of ["solved", "closed"]) {
      const from = `t34-${end}@example.com`;
      const id = await newTicket(from);
      await t.call(t.cookieA, `/api/desk/conversations/${id}/status`, { status: end });
      await t.mailIn({ from, text: "Sorry, one more thing." });
      expect(await statusOf(id), end).toBe("waiting_us");
    }
  });

  it("a reopened ticket is no longer solved: its solved time is cleared, and solving again sets a new one", async () => {
    const id = (await t.mailIn({ from: "reopen@example.com", text: "My gears slip." })).body.conversationId as number;
    const { setStatus } = await import("../src/server/tickets");
    const staff = { userId: t.userA, accountId: t.accountA, name: "Maya", email: "", role: "owner", accountName: "Harbor Bikes", textLine: null } as never;
    const at = async () => (await t.rowsA<{ solved_at: Date | null }>(`SELECT solved_at FROM conversations WHERE id = $1`, [id]))[0].solved_at;
    await setStatus(staff, id, "solved");
    expect(await at()).not.toBeNull();
    await t.rowsA(`UPDATE conversations SET solved_at = '2020-01-01' WHERE id = $1 RETURNING id`, [id]);
    expect((await setStatus(staff, id, "open")).ok).toBe(true);
    expect(await at()).toBeNull();
    await setStatus(staff, id, "solved");
    expect(new Date((await at())!).getFullYear()).toBeGreaterThan(2020);
  });
});

describe("assignment (task 26)", () => {
  it("a ticket can be given to a person on the account; 'mine', 'unassigned' and 'all' show the right tickets", async () => {
    const mine = await newTicket("t26a@example.com"), theirs = await newTicket("t26b@example.com"), nobody = await newTicket("t26c@example.com");
    expect((await t.call(t.cookieA, `/api/desk/conversations/${mine}/assign`, { userId: t.userA })).body.ok).toBe(true);
    expect((await t.call(t.cookieA, `/api/desk/conversations/${theirs}/assign`, { userId: leo })).body.ok).toBe(true);
    const ids = async (cookie: string, view: string) => (await list(cookie, `?view=${view}`)).map((c) => c.id);
    expect(await ids(t.cookieA, "mine")).toEqual([mine]);
    expect(await ids(cookieLeo, "mine")).toEqual([theirs]);
    const un = await ids(t.cookieA, "unassigned");
    expect(un).toContain(nobody); expect(un).not.toContain(mine); expect(un).not.toContain(theirs);
    const all = await ids(t.cookieA, "all");
    for (const id of [mine, theirs, nobody]) expect(all).toContain(id);
    expect((await t.call(t.cookieA, `/api/desk/conversations/${mine}/assign`, { userId: null })).body.ok).toBe(true);
    expect(await ids(t.cookieA, "mine")).toEqual([]);
  });

  it("a ticket cannot be given to a person on another account, or to nobody real", async () => {
    const { sys } = await import("../src/server/db");
    const other = (await sys((q) => q.query<{ id: number }>(`SELECT id FROM users WHERE account_id = $1`, [t.accountB]))).rows[0].id;
    const id = await newTicket("t26d@example.com");
    expect((await t.call(t.cookieA, `/api/desk/conversations/${id}/assign`, { userId: other })).body.ok).toBe(false);
    expect((await t.call(t.cookieA, `/api/desk/conversations/${id}/assign`, { userId: 99999 })).body.ok).toBe(false);
    expect((await t.rowsA(`SELECT assigned_to FROM conversations WHERE id = $1`, [id]))[0].assigned_to).toBeNull();
    expect(((await t.call(t.cookieA, "/api/desk/team")).body.team as Array<{ name: string }>).map((u) => u.name)).toEqual(["Maya", "Leo"]);
  });
});

describe("priority and due date (task 27)", () => {
  it("sets a priority and a due date, filters by priority, and refuses nonsense", async () => {
    const id = await newTicket("t27@example.com");
    expect((await t.call(t.cookieA, `/api/desk/conversations/${id}/priority`, { priority: "urgent", dueAt: "2027-01-15T17:00:00Z" })).body.ok).toBe(true);
    const row = (await list(t.cookieA, "?priority=urgent")).find((c) => c.id === id);
    expect(row).toMatchObject({ priority: "urgent", dueAt: "2027-01-15T17:00:00.000Z" });
    expect((await list(t.cookieA, "?priority=low")).some((c) => c.id === id)).toBe(false);
    expect((await t.call(t.cookieA, `/api/desk/conversations/${id}/priority`, { priority: "critical" })).body.ok).toBe(false);
    expect((await t.call(t.cookieA, `/api/desk/conversations/${id}/priority`, { priority: "high", dueAt: "next week sometime" })).body.ok).toBe(false);
    expect((await t.call(t.cookieA, `/api/desk/conversations/${id}/priority`, { priority: "normal" })).body.ok).toBe(true);
    expect((await t.rowsA(`SELECT priority, due_at FROM conversations WHERE id = $1`, [id]))[0]).toEqual({ priority: "normal", due_at: null });
  });
});

describe("tags (task 28)", () => {
  it("adds, tidies, removes and filters by tag; the same tag twice is one tag", async () => {
    const id = await newTicket("t28@example.com"), other = await newTicket("t28b@example.com");
    expect((await t.call(t.cookieA, `/api/desk/conversations/${id}/tags`, { tag: "  Refund Request! " })).body.tags).toEqual(["refund-request"]);
    await t.call(t.cookieA, `/api/desk/conversations/${id}/tags`, { tag: "refund request" });
    expect((await t.call(t.cookieA, `/api/desk/conversations/${id}/tags`, { tag: "vip" })).body.tags).toEqual(["refund-request", "vip"]);
    const tagged = (await list(t.cookieA, "?tag=VIP")).map((c) => c.id);
    expect(tagged).toEqual([id]); expect(tagged).not.toContain(other);
    expect((await t.call(t.cookieA, `/api/desk/conversations/${id}/tags`, { tag: "vip", add: false })).body.tags).toEqual(["refund-request"]);
    expect((await t.call(t.cookieA, `/api/desk/conversations/${id}/tags`, { tag: "!!!" })).body.ok).toBe(false);
    expect((await t.call(t.cookieA, `/api/desk/conversations/${id}`)).body.tags).toEqual(["refund-request"]);
  });
});

describe("internal notes (task 29)", () => {
  it("a note is shown to the team and is never a message, a draft or a send", async () => {
    const v = "visitor-notes-0001";
    await t.pub("/api/public/chat", { key: "demo-harbor-bikes", visitorKey: v, message: "Do you rent kayaks?" });
    const id = (await t.rowsA(`SELECT id FROM conversations WHERE visitor_key = $1`, [v]))[0].id;
    const before = { messages: (await t.rowsA(`SELECT count(*)::int n FROM messages`))[0].n, drafts: (await t.rowsA(`SELECT count(*)::int n FROM drafts`))[0].n, sent: (await t.rowsA(`SELECT count(*)::int n FROM sent_messages`))[0].n, outbox: (await t.rowsA(`SELECT count(*)::int n FROM outbox`))[0].n };
    const SECRET = "INTERNAL: this customer was rude on the phone last month";
    expect((await t.call(t.cookieA, `/api/desk/conversations/${id}/notes`, { body: SECRET })).body.ok).toBe(true);
    const seen = (await t.call(cookieLeo, `/api/desk/conversations/${id}`)).body;
    expect(seen.notes).toMatchObject([{ author: "Maya", body: SECRET }]);
    // The visitor's page reads the conversation and must not see it.
    const page = JSON.stringify((await t.pub(`/api/public/chat?key=demo-harbor-bikes&visitorKey=${v}`)).body);
    expect(page).not.toContain("INTERNAL");
    const after = { messages: (await t.rowsA(`SELECT count(*)::int n FROM messages`))[0].n, drafts: (await t.rowsA(`SELECT count(*)::int n FROM drafts`))[0].n, sent: (await t.rowsA(`SELECT count(*)::int n FROM sent_messages`))[0].n, outbox: (await t.rowsA(`SELECT count(*)::int n FROM outbox`))[0].n };
    expect(after).toEqual(before);
  });

  it("the send door cannot be handed a note: it sends only an approved draft of that conversation", async () => {
    const { sendToCustomer } = await import("../src/server/sendDoor");
    const id = await newTicket("t29@example.com");
    const noteId = (await t.call(t.cookieA, `/api/desk/conversations/${id}/notes`, { body: "do not send me" })).body.id as number;
    const out = await sendToCustomer({ account: { id: t.accountA, name: "Harbor Bikes" }, approval: { by: "pressed", userId: t.userA, draftId: noteId + 100000 }, channel: "email", to: "t29@example.com", body: "do not send me", conversationId: id, inReplyTo: null });
    expect(out.sent).toBe(false);
    expect((await t.rowsA(`SELECT 1 FROM outbox WHERE body = 'do not send me'`)).length).toBe(0);
  });

  it("another account cannot read or add a note, and an empty note is refused", async () => {
    const id = await newTicket("t29b@example.com");
    await t.call(t.cookieA, `/api/desk/conversations/${id}/notes`, { body: "ours" });
    expect((await t.call(t.cookieB, `/api/desk/conversations/${id}/notes`, { body: "theirs" })).body.ok).toBe(false);
    expect((await t.call(t.cookieB, `/api/desk/conversations/${id}`)).status).toBe(404);
    expect((await t.rowsB(`SELECT 1 FROM notes`)).length).toBe(0);
    expect((await t.call(t.cookieA, `/api/desk/conversations/${id}/notes`, { body: "  " })).body.ok).toBe(false);
  });
});

describe("saved replies (task 30)", () => {
  it("fills each field, and leaves a field with no value visible and listed", async () => {
    const { fillFields } = await import("../src/server/tickets");
    expect(fillFields("Hi {{first_name}} ({{ customer_name }}), ticket {{ticket_number}}. {{agent_name}}, {{business_name}}", { first_name: "Ada", customer_name: "Ada Moreno", ticket_number: "7", agent_name: "Maya", business_name: "Harbor Bikes" }))
      .toEqual({ text: "Hi Ada (Ada Moreno), ticket 7. Maya, Harbor Bikes", missing: [] });
    expect(fillFields("Hi {{first_name}}, ticket {{ticket_number}}", { ticket_number: "7", first_name: "  " })).toEqual({ text: "Hi {{first_name}}, ticket 7", missing: ["first_name"] });
  });

  it("fills a saved reply for a conversation as text for the reply box, and sends nothing", async () => {
    const withName = (await t.mailIn({ from: "Ada Moreno <t30@example.com>", text: "Is my bike ready?" })).body.conversationId;
    const noName = await newTicket("t30b@example.com");
    const reply = ((await t.call(t.cookieA, "/api/desk/saved-replies")).body.replies as Array<{ id: number; title: string }>).find((r) => r.title === "Thanks, looking into it")!;
    const sentBefore = (await t.rowsA(`SELECT count(*)::int n FROM sent_messages`))[0].n;
    const a = (await t.call(t.cookieA, `/api/desk/saved-replies/${reply.id}/fill`, { conversationId: withName })).body;
    expect(a.missing).toEqual([]);
    expect(a.text).toContain("Hi Ada,"); expect(a.text).toContain(`ticket ${withName}.`); expect(a.text).toContain("Maya, Harbor Bikes");
    const b = (await t.call(t.cookieA, `/api/desk/saved-replies/${reply.id}/fill`, { conversationId: noName })).body;
    expect(b.missing).toEqual(["first_name"]);
    expect(b.text).toContain("{{first_name}}");
    expect((await t.rowsA(`SELECT count(*)::int n FROM sent_messages`))[0].n).toBe(sentBefore);
  });

  it("saves a new reply, refuses an unknown field, and keeps replies inside the account", async () => {
    expect((await t.call(t.cookieA, "/api/desk/saved-replies", { title: "Closed Monday", body: "Hi {{first_name}}, we are closed on Monday." })).body.ok).toBe(true);
    expect((await t.call(t.cookieA, "/api/desk/saved-replies", { title: "Bad", body: "Hi {{credit_card}}" })).body).toMatchObject({ ok: false });
    expect((await t.call(t.cookieA, "/api/desk/saved-replies", { title: "", body: "x" })).body.ok).toBe(false);
    expect((await t.call(t.cookieB, "/api/desk/saved-replies")).body.replies).toEqual([]);
  });
});

describe("search (task 31)", () => {
  it("finds tickets by words in a message, by customer, by tag and by status, and combines them", async () => {
    const a = (await t.mailIn({ from: "Zofia Wrobel <zofia@example.com>", subject: "Squeaky brakes", text: "My brakes make a terrible squealing noise after the service." })).body.conversationId;
    const b = (await t.mailIn({ from: "Otto Brandt <otto@example.com>", text: "The brakes feel soft." })).body.conversationId;
    await t.call(t.cookieA, `/api/desk/conversations/${a}/tags`, { tag: "workshop" });
    await t.call(t.cookieA, `/api/desk/conversations/${b}/status`, { status: "solved" });
    const ids = async (query: string) => (await list(t.cookieA, query)).map((c) => c.id).sort();
    expect(await ids("?q=squealing")).toEqual([a]);
    expect(await ids("?q=brakes")).toEqual([a, b].sort());
    expect(await ids("?q=BRAKES%20soft")).toEqual([b]);
    expect(await ids("?q=zofia")).toEqual([a]);
    expect(await ids("?q=otto@example.com")).toEqual([b]);
    expect(await ids("?q=squeaky")).toEqual([a]);
    expect(await ids("?q=brakes&status=solved")).toEqual([b]);
    expect(await ids("?q=brakes&status=active")).toEqual([a]);
    expect(await ids("?q=brakes&tag=workshop")).toEqual([a]);
    expect(await ids("?q=no-such-word-anywhere")).toEqual([]);
  });

  it("treats search signs as plain text and never reaches another account", async () => {
    await t.mailIn({ from: "pct@example.com", text: "I want 100% of my money back" });
    expect((await list(t.cookieA, "?q=100%25")).length).toBe(1);
    expect((await list(t.cookieA, "?q=%25")).every((c) => /%/.test(c.last))).toBe(true);
    expect((await list(t.cookieA, `?q=${encodeURIComponent("'; DROP TABLE messages; --")}`))).toEqual([]);
    expect((await t.rowsA(`SELECT count(*)::int n FROM messages`))[0].n).toBeGreaterThan(0);
    // "notebook" is in the second account's mail only.
    expect(await list(t.cookieA, "?q=notebook")).toEqual([]);
    expect((await list(t.cookieB, "?q=notebook")).length).toBe(1);
  });
});
