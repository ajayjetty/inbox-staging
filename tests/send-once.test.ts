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

  it("the key ignores case and spacing, and differs by account, channel, person, words and the message answered", async () => {
    const { sendKeyOf } = await import("../src/server/sendLedger");
    const k = sendKeyOf(1, "email", "a@example.com", "Hello  there", 5);
    expect(sendKeyOf(1, "email", " A@Example.com ", "hello there", 5)).toBe(k);
    for (const other of [sendKeyOf(2, "email", "a@example.com", "Hello there", 5), sendKeyOf(1, "text", "a@example.com", "Hello there", 5), sendKeyOf(1, "email", "b@example.com", "Hello there", 5), sendKeyOf(1, "email", "a@example.com", "Hello", 5), sendKeyOf(1, "email", "a@example.com", "Hello there", 6)]) expect(other).not.toBe(k);
  });
});
