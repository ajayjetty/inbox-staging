import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { boot, type Booted } from "./helper";

let t: Booted;
let calls: string[] = [];
beforeAll(async () => {
  t = await boot();
  (await import("../src/server/carriers")).setCarrierForTests({ name: "fake", async send(m) { calls.push(m.to); return { ok: true, id: "fake" }; } });
});
afterAll(async () => { (await import("../src/server/carriers")).setCarrierForTests(null); await t.stop(); });

describe("opt-outs are respected", () => {
  it("knows the stop words and plain-language requests, and does not mistake ordinary messages for them", async () => {
    const { isOptOutRequest } = await import("../src/server/standInReader");
    for (const yes of ["STOP", "stop.", " Unsubscribe ", "quit", "END", "cancel", "revoke", "opt out", "OPT-OUT", "Please stop texting me", "stop messaging me!!", "don't text me again", "do not contact me", "take me off your list", "remove my number", "Unsubscribe me please", "no more texts", "leave me alone", "I want to opt out"])
      expect(isOptOutRequest(yes), yes).toBe(true);
    for (const no of ["Where does the bus stop near your shop?", "Can I cancel my service booking for Friday?", "What time does the sale end?", "I quit smoking and took up cycling", "Please remove the old tyre and fit a new one", "Hello", ""])
      expect(isOptOutRequest(no), no).toBe(false);
  });

  it("a STOP text opts the number out, writes no draft, and a later reply to it is refused", async () => {
    await t.textIn({ From: "+12025550191", Body: "Do you ship parts?" });
    const conv = (await t.rowsA(`SELECT id FROM conversations WHERE visitor_key = '+12025550191'`))[0].id;
    await t.textIn({ From: "+12025550191", Body: "STOP" });
    expect((await t.rowsA(`SELECT opt_out_text FROM customers WHERE phone = '+12025550191'`))[0].opt_out_text).toBe(true);
    expect((await t.rowsA(`SELECT 1 FROM audit WHERE action = 'opted_out' AND conversation_id = $1`, [conv])).length).toBe(1);
    calls = [];
    const draft = await t.waitingDraft(conv);
    const viaDraft = await t.call(t.cookieA, `/api/desk/drafts/${draft.id}/send`, {});
    expect(viaDraft.body.sent).toBe(false);
    expect(viaDraft.body.refused).toMatch(/asked not to be contacted/);
    const typed = await t.call(t.cookieA, `/api/desk/conversations/${conv}/reply`, { body: "Sorry to see you go" });
    expect(typed.body.sent).toBe(false);
    expect(calls).toEqual([]);
    expect((await t.rowsA(`SELECT 1 FROM audit WHERE action = 'send_refused' AND conversation_id = $1`, [conv])).length).toBe(2);
  });

  it("a plain-language request from a number never seen before is still recorded", async () => {
    await t.textIn({ From: "(202) 555-0192", Body: "please stop texting me" });
    expect((await t.rowsA(`SELECT opt_out_text FROM customers WHERE phone = '+12025550192'`))[0].opt_out_text).toBe(true);
    const conv = (await t.rowsA(`SELECT id FROM conversations WHERE visitor_key = '+12025550192'`))[0].id;
    expect(await t.waitingDraft(conv)).toBeUndefined();
  });

  it("the same number written another way is still opted out", async () => {
    const { optedOut } = await import("../src/server/optOuts");
    const stopped = await optedOut(t.accountA);
    for (const n of ["+12025550192", "202-555-0192", "1 (202) 555 0192", "2025550192"]) expect(stopped.hasLine(n), n).toBe(true);
    expect(stopped.hasLine("+12025550193")).toBe(false);
  });

  it("an unsubscribe email opts the address out and a reply to it is refused, whatever the letter case", async () => {
    const first = await t.mailIn({ from: "Tess Varga <Tess.Varga@example.com>", text: "Do you ship parts?" });
    await t.mailIn({ from: "tess.varga@example.com", subject: "unsubscribe", text: "Please take me off your list." });
    expect((await t.rowsA(`SELECT opt_out_email FROM customers WHERE email = 'tess.varga@example.com'`))[0].opt_out_email).toBe(true);
    calls = [];
    const out = await t.call(t.cookieA, `/api/desk/conversations/${first.body.conversationId}/reply`, { body: "Yes we do." });
    expect(out.body.sent).toBe(false);
    expect(calls).toEqual([]);
  });

  it("an opt-out on one channel or in one account does not block the other", async () => {
    const { optedOut } = await import("../src/server/optOuts");
    expect((await optedOut(t.accountA)).hasEmail("tess.varga@example.com")).toBe(true);
    expect((await optedOut(t.accountB)).hasEmail("tess.varga@example.com")).toBe(false);
    expect((await optedOut(t.accountB)).hasLine("+12025550191")).toBe(false);
  });

  it("a failed opt-out read sends nothing: it is never read as 'nobody has opted out'", async () => {
    const { failNextOptOutReadForTests } = await import("../src/server/optOuts");
    const r = await t.mailIn({ from: "uma@example.com", text: "Can I return an unused item?" });
    const draft = await t.waitingDraft(r.body.conversationId);
    calls = [];
    failNextOptOutReadForTests();
    const out = await t.call(t.cookieA, `/api/desk/drafts/${draft.id}/send`, {});
    expect(out.body.sent).toBe(false);
    expect(out.body.notRead).toBe(true);
    expect(calls).toEqual([]);
    // The draft is still waiting, and goes once the read works again.
    expect((await t.call(t.cookieA, `/api/desk/drafts/${draft.id}/send`, {})).body.sent).toBe(true);
    expect(calls).toEqual(["uma@example.com"]);
  });
});
