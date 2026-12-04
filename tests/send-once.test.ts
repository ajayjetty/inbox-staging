import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { boot, type Booted } from "./helper";

let t: Booted;
let calls: string[] = [];
let mode: "ok" | "refuse" | "throw" = "ok";
beforeAll(async () => {
  t = await boot();
  const { setCarrierForTests } = await import("../src/server/carriers");
  setCarrierForTests({ name: "fake", async send(m) {
    calls.push(m.to);
    await new Promise((r) => setTimeout(r, 30));
    if (mode === "throw") throw new Error("the line dropped");
    return mode === "refuse" ? { ok: false, error: "bad address", refusal: true } : { ok: true, id: `fake-${calls.length}` };
  } });
});
afterAll(async () => { (await import("../src/server/carriers")).setCarrierForTests(null); await t.stop(); });

describe("the same message cannot go twice", () => {
  it("two presses of Send at the same moment send one message", async () => {
    const r = await t.mailIn({ from: "pat@example.com", text: "Can I return an unused item?" });
    const draft = await t.waitingDraft(r.body.conversationId);
    calls = []; mode = "ok";
    const outs = await Promise.all([1, 2, 3, 4].map(() => t.call(t.cookieA, `/api/desk/drafts/${draft.id}/send`, {})));
    expect(calls).toEqual(["pat@example.com"]);
    expect(outs.filter((o) => o.body.sent).length).toBe(1);
    expect((await t.rowsA(`SELECT 1 FROM messages WHERE conversation_id = $1 AND sender = 'person'`, [r.body.conversationId])).length).toBe(1);
    expect((await t.rowsA(`SELECT status FROM sent_messages WHERE recipient = 'pat@example.com'`)).map((x) => x.status)).toEqual(["sent"]);
  });

  it("pressing Send again later on the same draft sends nothing more", async () => {
    const r = await t.mailIn({ from: "quinn@example.com", text: "Can I return an unused item?" });
    const draft = await t.waitingDraft(r.body.conversationId);
    calls = []; mode = "ok";
    expect((await t.call(t.cookieA, `/api/desk/drafts/${draft.id}/send`, {})).body.sent).toBe(true);
    const again = await t.call(t.cookieA, `/api/desk/drafts/${draft.id}/send`, {});
    expect(again.body.sent).toBe(false);
    expect(again.body.already).toBe(true);
    expect(calls.length).toBe(1);
  });

  it("a person's own reply typed twice with the same words, at the same moment, goes once", async () => {
    const r = await t.textIn({ From: "+12025550181", Body: "Are you open Sunday?" });
    expect(r.status).toBe(200);
    const conv = (await t.rowsA(`SELECT id FROM conversations WHERE visitor_key = '+12025550181'`))[0].id;
    calls = []; mode = "ok";
    const outs = await Promise.all([1, 2, 3].map(() => t.call(t.cookieA, `/api/desk/conversations/${conv}/reply`, { body: "We are closed on Sunday." })));
    expect(calls).toEqual(["+12025550181"]);
    expect((await t.rowsA(`SELECT 1 FROM messages WHERE conversation_id = $1 AND sender = 'person'`, [conv])).length).toBe(1);
    expect(outs.filter((o) => o.body.sent).length).toBe(1);
  });

  it("the same words can be said again once the customer has written again", async () => {
    const conv = (await t.rowsA(`SELECT id FROM conversations WHERE visitor_key = '+12025550181'`))[0].id;
    calls = []; mode = "ok";
    expect((await t.call(t.cookieA, `/api/desk/conversations/${conv}/reply`, { body: "We are closed on Sunday." })).body.sent).toBe(false);
    await t.textIn({ From: "+12025550181", Body: "And Monday?" });
    expect((await t.call(t.cookieA, `/api/desk/conversations/${conv}/reply`, { body: "We are closed on Sunday." })).body.sent).toBe(true);
    expect(calls.length).toBe(1);
  });

  it("when the carrier gives no answer the message is not sent again by itself", async () => {
    const r = await t.mailIn({ from: "ray@example.com", text: "Can I return an unused item?" });
    const draft = await t.waitingDraft(r.body.conversationId);
    calls = []; mode = "throw";
    const first = await t.call(t.cookieA, `/api/desk/drafts/${draft.id}/send`, {});
    expect(first.body.sent).toBe(false);
    mode = "ok";
    const second = await t.call(t.cookieA, `/api/desk/drafts/${draft.id}/send`, {});
    expect(second.body.sent).toBe(false);
    expect(second.body.refused).toMatch(/may or may not have gone|already went/);
    expect(calls.length).toBe(1);
  });

  it("a carrier refusal proves nothing went, so the same message may be tried again", async () => {
    const r = await t.mailIn({ from: "sky@example.com", text: "Can I return an unused item?" });
    const draft = await t.waitingDraft(r.body.conversationId);
    calls = []; mode = "refuse";
    expect((await t.call(t.cookieA, `/api/desk/drafts/${draft.id}/send`, {})).body.sent).toBe(false);
    mode = "ok";
    expect((await t.call(t.cookieA, `/api/desk/drafts/${draft.id}/send`, {})).body.sent).toBe(true);
    expect(calls.length).toBe(2);
  });

  it("a send still under way is not repeated because the customer wrote again meanwhile: not by the background job, not by a second press", async () => {
    const { sendDue } = await import("../src/server/desk");
    const { setCarrierForTests } = await import("../src/server/carriers");
    const account = { id: t.accountA, name: "Harbor Bikes", text_line: "+12025550100" };
    for (const how of ["job", "press"] as const) {
      const from = `slow-${how}@example.com`;
      const conv = (await t.mailIn({ from, text: "Do you ship parts?" })).body.conversationId;
      const sent: string[] = []; let answer = () => {}, reached = () => {};
      const atCarrier = new Promise<void>((r) => { reached = r; });
      setCarrierForTests({ name: "slow", async send(m) { sent.push(m.to); reached(); if (sent.length === 1) await new Promise<void>((r) => { answer = r; }); return { ok: true, id: `slow-${how}-${sent.length}` }; } });
      const out = how === "job" ? (await t.call(t.cookieA, `/api/desk/conversations/${conv}/reply`, { body: "Yes we do.", sendAt: new Date(Date.now() + 600_000).toISOString() })).body : null;
      const draftId = out?.draftId ?? (await t.waitingDraft(conv)).id;
      const go = () => how === "job" ? sendDue(account, new Date(Date.now() + 601_000)) : t.call(t.cookieA, `/api/desk/drafts/${draftId}/send`, {});
      const first = go();
      await atCarrier;
      await t.mailIn({ from, text: "Hello, are you there?" });
      await go();
      expect(sent, how).toEqual([from]);
      answer(); await first;
      await go();
      expect(sent, how).toEqual([from]);
      expect((await t.rowsA(`SELECT status FROM drafts WHERE id = $1`, [draftId]))[0].status, how).toBe("sent");
      expect((await t.rowsA(`SELECT 1 FROM messages WHERE conversation_id = $1 AND sender = 'person'`, [conv])).length, how).toBe(1);
      // What the customer wrote meanwhile is still waiting for an answer.
      expect((await t.rowsA(`SELECT status FROM conversations WHERE id = $1`, [conv]))[0].status, how).not.toBe("waiting_customer");
      expect(await t.waitingDraft(conv), how).toBeDefined();
    }
  });

  it("a reply that went just before the server stopped is written into the thread once, and is not left waiting to go", async () => {
    const { sendDue } = await import("../src/server/desk");
    const { setCarrierForTests } = await import("../src/server/carriers");
    const account = { id: t.accountA, name: "Harbor Bikes", text_line: "+12025550100" };
    const conv = (await t.mailIn({ from: "cut-off@example.com", text: "Do you ship parts?" })).body.conversationId;
    const sent: string[] = [];
    setCarrierForTests({ name: "fake", async send(m) { sent.push(m.to); return { ok: true, id: "went-1" }; } });
    const { draftId } = (await t.call(t.cookieA, `/api/desk/conversations/${conv}/reply`, { body: "Yes we do.", sendAt: new Date(Date.now() + 600_000).toISOString() })).body;
    const later = new Date(Date.now() + 601_000);
    await sendDue(account, later);
    // As the database is when the server stops between the carrier's answer and the thread: the ledger says sent, nothing else does.
    await t.rowsA(`DELETE FROM messages WHERE conversation_id = $1 AND sender = 'person'`, [conv]);
    await t.rowsA(`UPDATE drafts SET status = 'scheduled', settled_at = NULL WHERE id = $1`, [draftId]);
    await sendDue(account, later);
    expect(sent).toEqual(["cut-off@example.com"]);
    expect((await t.rowsA(`SELECT status FROM drafts WHERE id = $1`, [draftId]))[0].status).toBe("sent");
    expect(await t.rowsA(`SELECT body, provider_id FROM messages WHERE conversation_id = $1 AND sender = 'person'`, [conv])).toEqual([{ body: "Yes we do.", provider_id: "went-1" }]);
    expect(await sendDue(account, later)).toEqual({ sent: [], refused: [] });
    expect((await t.rowsA(`SELECT 1 FROM messages WHERE conversation_id = $1 AND sender = 'person'`, [conv])).length).toBe(1);
  });

  it("the key ignores case and spacing, and differs by account, channel, person, words and the message answered", async () => {
    const { sendKeyOf } = await import("../src/server/sendLedger");
    const k = sendKeyOf(1, "email", "a@example.com", "Hello  there", 5);
    expect(sendKeyOf(1, "email", " A@Example.com ", "hello there", 5)).toBe(k);
    for (const other of [sendKeyOf(2, "email", "a@example.com", "Hello there", 5), sendKeyOf(1, "text", "a@example.com", "Hello there", 5), sendKeyOf(1, "email", "b@example.com", "Hello there", 5), sendKeyOf(1, "email", "a@example.com", "Hello", 5), sendKeyOf(1, "email", "a@example.com", "Hello there", 6)]) expect(other).not.toBe(k);
  });
});
