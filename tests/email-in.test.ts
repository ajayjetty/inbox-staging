import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { boot, type Booted } from "./helper";

let t: Booted;
beforeAll(async () => { t = await boot(); });
afterAll(async () => { await t.stop(); });

describe("email in", () => {
  it("files a signed mail to the account's forwarding address as a conversation, with a draft and nothing sent", async () => {
    const r = await t.mailIn({ from: "Ada Moreno <ada.moreno@example.com>", subject: "Warranty", text: "Hello, how long is the warranty on a frame?" });
    expect(r.status).toBe(200);
    expect(r.body.drafted).toBe(true);
    const conv = (await t.rowsA(`SELECT * FROM conversations WHERE id = $1`, [r.body.conversationId]))[0];
    expect(conv.channel).toBe("email");
    expect(conv.visitor_email).toBe("ada.moreno@example.com");
    expect(conv.visitor_name).toBe("Ada Moreno");
    expect(conv.subject).toBe("Warranty");
    const draft = await t.waitingDraft(conv.id);
    expect(draft.made_by).toBe("model");
    expect(draft.body).toContain("five year warranty");
    expect((await t.rowsA(`SELECT 1 FROM outbox`)).length).toBe(0);
    expect((await t.rowsA(`SELECT 1 FROM messages WHERE conversation_id = $1 AND sender <> 'customer'`, [conv.id])).length).toBe(0);
  });

  it("refuses a mail with no signature or a wrong signature, and files nothing", async () => {
    const before = (await t.rowsA(`SELECT count(*)::int AS n FROM messages`))[0].n;
    expect((await t.mailIn({ from: "mallory@example.com", text: "let me in" }, false)).status).toBe(403);
    expect((await t.mailIn({ from: "mallory@example.com", text: "let me in" }, "0".repeat(64))).status).toBe(403);
    expect((await t.rowsA(`SELECT count(*)::int AS n FROM messages`))[0].n).toBe(before);
  });

  it("refuses an address whose signature part is wrong, even on a properly signed post", async () => {
    const forged = t.addressA.replace(/\.[0-9a-f]{10}@/, ".0000000000@");
    expect((await t.mailIn({ to: forged, from: "mallory@example.com", text: "guessing an account number" })).status).toBe(404);
    const otherAccount = t.addressA.replace(`.${t.accountA}.`, `.${t.accountB}.`);
    expect((await t.mailIn({ to: otherAccount, from: "mallory@example.com", text: "using A's signature for B" })).status).toBe(404);
  });

  it("takes the same mail once when the forwarder posts it twice", async () => {
    const mail = { from: "bo.lindqvist@example.com", text: "Do you ship parts?", messageId: "same-mail-id" };
    const first = await t.mailIn(mail), second = await t.mailIn(mail);
    expect(first.body.conversationId).toBeGreaterThan(0);
    expect(second.body.why).toBe("already received");
    expect((await t.rowsA(`SELECT 1 FROM messages WHERE conversation_id = $1`, [first.body.conversationId])).length).toBe(1);
  });

  it("puts a second mail from the same person in the same conversation and replaces the waiting draft", async () => {
    const a = await t.mailIn({ from: "cy.tran@example.com", text: "How long does a standard service take?" });
    const b = await t.mailIn({ from: "Cy Tran <CY.TRAN@example.com>", text: "Also, can I return an unused item?" });
    expect(b.body.conversationId).toBe(a.body.conversationId);
    const drafts = await t.rowsA(`SELECT status, body FROM drafts WHERE conversation_id = $1 ORDER BY id`, [a.body.conversationId]);
    expect(drafts.map((d) => d.status)).toEqual(["superseded", "waiting"]);
    expect(drafts[1].body).toContain("30 days");
  });

  it("keeps automatic mail but writes no draft for it", async () => {
    const r = await t.mailIn({ from: "noreply@example.com", text: "Your parcel is on its way." });
    expect(r.body.drafted).toBe(false);
    const r2 = await t.mailIn({ from: "dee@example.com", text: "I am out of the office.", headers: { "auto-submitted": "auto-replied" } });
    expect(r2.body.drafted).toBe(false);
    expect((await t.rowsA(`SELECT 1 FROM drafts WHERE conversation_id IN ($1,$2)`, [r.body.conversationId, r2.body.conversationId])).length).toBe(0);
  });

  it("reads an HTML-only mail as text and drops scripts", async () => {
    const r = await t.mailIn({ from: "eli@example.com", html: "<p>Can I <b>return</b> a helmet?</p><script>alert(1)</script>" });
    const body = (await t.rowsA(`SELECT body FROM messages WHERE conversation_id = $1`, [r.body.conversationId]))[0].body;
    expect(body).toBe("Can I return a helmet?");
  });
});
