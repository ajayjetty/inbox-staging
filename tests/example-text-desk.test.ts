import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { boot, type Booted } from "./helper";

let t: Booted;
beforeAll(async () => { t = await boot(); });
afterAll(async () => { await t.stop(); });

describe("the text desk example (task 106)", () => {
  const land = async (line: string) => { const c = (await t.rowsA(`SELECT c.id, c.priority, (SELECT name FROM teams WHERE id = c.team_id) AS team, c.assigned_to, ARRAY(SELECT tag FROM conversation_tags x WHERE x.conversation_id = c.id ORDER BY tag) AS tags FROM conversations c WHERE channel = 'text' AND visitor_key = $1`, [line]))[0]; const d = await t.waitingDraft(c.id); return { ...c, draft: d?.body as string | undefined, source: d?.source_article_id as number | null | undefined }; };

  it("loads with no problems, and each kind of text lands as its file says", async () => {
    const { applySetup } = await import("../src/server/setupFile");
    const staff = { userId: t.userA, accountId: t.accountA, name: "Maya", email: "", role: "owner", accountName: "Harbor Bikes", textLine: "+12025550100" };
    expect(await applySetup(staff, JSON.parse(readFileSync("examples/text-desk/setup.json", "utf8")))).toEqual({ teams: 1, rules: 3, problems: [] });
    expect((await t.call(t.cookieA, "/api/desk/settings")).body).toMatchObject({ timezone: "America/Chicago", quietStart: "20:00", quietEnd: "08:00", undoSeconds: 10, firstReplyMinutes: 30 });

    await t.textIn({ From: "+12025550181", Body: "Can I move my appointment to Friday?" });
    const move = await land("+12025550181");
    expect(move).toMatchObject({ team: "Dispatch", tags: ["booking"], priority: "normal" });
    expect(move.assigned_to).not.toBeNull(); expect(move.draft).toContain("move or cancel a visit (your appointment) free of charge");

    await t.textIn({ From: "+12025550182", Body: "How much is a call-out?" });
    expect((await land("+12025550182")).draft).toContain("a call-out is 60 dollars");

    await t.textIn({ From: "+12025550183", Body: "We have a leak under the sink" });
    const leak = await land("+12025550183");
    expect(leak).toMatchObject({ team: "Dispatch", priority: "urgent", tags: ["urgent"], source: null });
    expect(leak.draft).toMatch(/looking into this/);

    await t.textIn({ From: "+12025550184", Body: "This is a gas emergency" });
    // "gas" and "emergency" are on this desk's "always a person" list: the AI writes no draft at all, and the ticket is marked for a person.
    const gas = await land("+12025550184");
    expect(gas.team).toBe("Dispatch");
    expect(gas.draft).toBeUndefined();
    expect((await t.rowsA<any>(`SELECT needs_person, handoff FROM conversations WHERE id = $1`, [gas.id]))[0]).toMatchObject({ needs_person: true, handoff: { reason: "topic" } });

    await t.textIn({ From: "+12025550185", Body: "Do you cover my town?" });
    await t.textIn({ From: "+12025550185", Body: "STOP" });
    expect((await t.rowsA(`SELECT opt_out_text FROM customers WHERE phone = '+12025550185'`))[0].opt_out_text).toBe(true);
    expect((await t.rowsA(`SELECT count(*)::int n FROM outbox`))[0].n).toBe(0);
  });

  it("holds a reply written in the customer's evening and offers the morning; with the undo window a sent text can be taken back", async () => {
    const { sendToCustomer } = await import("../src/server/sendDoor");
    const c = (await t.rowsA(`SELECT id FROM conversations WHERE visitor_key = '+12025550182'`))[0].id, d = await t.waitingDraft(c);
    await t.rowsA(`UPDATE drafts SET approved_by = $2 WHERE id = $1`, [d.id, t.userA]);
    // 21:30 in Chicago on a winter evening is 03:30 UTC the next day.
    const held = await sendToCustomer({ account: { id: t.accountA, name: "Harbor Bikes", text_line: "+12025550100" }, approval: { by: "pressed", userId: t.userA, draftId: d.id }, channel: "text", to: "+12025550182", body: d.body, conversationId: c, inReplyTo: d.in_reply_to, now: new Date("2027-01-13T03:30:00Z") });
    expect(held).toMatchObject({ sent: false, quietUntil: "2027-01-13T14:00:00.000Z" });
    await t.rowsA(`UPDATE drafts SET approved_by = NULL WHERE id = $1`, [d.id]);
    const out = (await t.call(t.cookieA, `/api/desk/drafts/${d.id}/send`, {})).body;
    expect(out.sent).toBe(false); expect(out.scheduledFor).toBeTruthy();
    expect((await t.call(t.cookieA, `/api/desk/drafts/${d.id}/undo`, {})).body.ok).toBe(true);
    expect((await t.rowsA(`SELECT count(*)::int n FROM outbox`))[0].n).toBe(0);
  });
});
