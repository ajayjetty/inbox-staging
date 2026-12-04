import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { boot, type Booted } from "./helper";

let t: Booted;
let calls: Array<{ to: string; body: string; attachments?: Array<{ filename: string; content: Buffer }> }> = [];
beforeAll(async () => {
  t = await boot();
  (await import("../src/server/carriers")).setCarrierForTests({ name: "fake", async send(m) { calls.push({ to: m.to, body: m.body, attachments: m.attachments }); return { ok: true, id: "fake" }; } });
  (await import("../src/server/connector")).setConnectorForTests({
    lookupOrder: async (n) => (n === "5512" ? { number: "5512", status: "delivered", total: 89, currency: "USD", placedAt: "2027-01-04T10:00:00Z" } : null),
    refund: async () => ({ id: "R-1", status: "done" }), updateContact: async () => undefined,
  });
});
afterAll(async () => { (await import("../src/server/carriers")).setCarrierForTests(null); (await import("../src/server/connector")).setConnectorForTests(null); await t.stop(); });

const post = (path: string, body: unknown, cookie = t.cookieA) => t.call(cookie, path, body).then((r) => r.body);
const b64 = (u: Uint8Array) => Buffer.from(u).toString("base64");

/** A made-up returns form, built here so the test needs no file on disk. */
async function returnsForm(): Promise<Uint8Array> {
  const pdf = await PDFDocument.create(), page = pdf.addPage([400, 500]), form = pdf.getForm();
  let y = 440;
  for (const name of ["Full name", "Email", "Order number", "Order date", "Refund amount", "Reason for return", "Date"]) { form.createTextField(name).addToPage(page, { x: 150, y, width: 200, height: 18 }); y -= 30; }
  form.createCheckBox("Item unused").addToPage(page, { x: 150, y, width: 14, height: 14 }); y -= 30;
  const drop = form.createDropdown("Refund to"); drop.addOptions(["Card", "Store credit"]); drop.addToPage(page, { x: 150, y, width: 200, height: 18 });
  return pdf.save();
}
const read = async (bytes: Uint8Array) => { const f = (await PDFDocument.load(bytes)).getForm(); return { text: (n: string) => f.getTextField(n).getText() ?? null, ticked: (n: string) => f.getCheckBox(n).isChecked(), chosen: (n: string) => f.getDropdown(n).getSelected() }; };

let formId = 0;
describe("upload your own form and link its blanks once (task 114)", () => {
  it("reads the blanks of a PDF form with their kinds and choices", async () => {
    const out = await post("/api/desk/forms", { name: "Returns form", filename: "returns form.pdf", contentBase64: b64(await returnsForm()) });
    expect(out.ok).toBe(true); formId = out.id;
    expect(out.blanks).toEqual([{ name: "Full name", kind: "text" }, { name: "Email", kind: "text" }, { name: "Order number", kind: "text" }, { name: "Order date", kind: "text" }, { name: "Refund amount", kind: "text" }, { name: "Reason for return", kind: "text" }, { name: "Date", kind: "text" }, { name: "Item unused", kind: "tick" }, { name: "Refund to", kind: "choice", options: ["Card", "Store credit"] }]);
  });

  it("refuses a file that is not a PDF, a PDF with no blanks, a nameless form and a file that is too large", async () => {
    expect((await post("/api/desk/forms", { name: "Notes", filename: "notes.pdf", contentBase64: b64(new TextEncoder().encode("just some text")) })).why).toBe("That file could not be read as a PDF.");
    const plain = await PDFDocument.create(); plain.addPage();
    expect((await post("/api/desk/forms", { name: "Flat", filename: "flat.pdf", contentBase64: b64(await plain.save()) })).why).toMatch(/has no blanks that can be filled/);
    expect((await post("/api/desk/forms", { name: " ", filename: "x.pdf", contentBase64: b64(await returnsForm()) })).why).toBe("Give the form a name.");
    const { saveForm, MAX_FORM_BYTES } = await import("../src/server/forms");
    expect((await saveForm({ userId: t.userA, accountId: t.accountA, name: "Maya", email: "", role: "owner", accountName: "", textLine: null }, "Huge", "huge.pdf", new Uint8Array(MAX_FORM_BYTES + 1))).why).toMatch(/too large/);
  });

  it("links blanks to named places a value can come from, refuses a blank or a place that does not exist, and keeps forms inside the account", async () => {
    await post("/api/desk/fields", { key: "refund_method", label: "Refund method", kind: "choice", choices: ["Card", "Store credit"] });
    const listed = (await t.call(t.cookieA, "/api/desk/forms")).body;
    expect(listed.sources.map((s: any) => s.key)).toEqual(expect.arrayContaining(["customer.name", "customer.email", "ticket.number", "today", "order.number", "order.total", "field.refund_method", "ask"]));
    expect((await post(`/api/desk/forms/${formId}/links`, { links: { "Shoe size": "customer.name" } })).why).toBe('The form has no blank called "Shoe size".');
    expect((await post(`/api/desk/forms/${formId}/links`, { links: { "Full name": "customer.password" } })).why).toBe('"customer.password" is not a place a value can come from.');
    expect((await post(`/api/desk/forms/${formId}/links`, { links: { "Full name": "customer.name", Email: "customer.email", "Order number": "order.number", "Order date": "order.placed", "Refund amount": "ask", "Reason for return": "ask", Date: "today", "Item unused": "ask", "Refund to": "field.refund_method" } })).ok).toBe(true);
    expect((await t.call(t.cookieB, "/api/desk/forms")).body.forms).toEqual([]);
    expect((await post(`/api/desk/forms/${formId}/links`, { links: {} }, t.cookieB)).ok).toBe(false);
  });

  it("uploading a new copy of the form keeps the links for blanks that are still there", async () => {
    const again = await post("/api/desk/forms", { name: "Returns form", filename: "returns-v2.pdf", contentBase64: b64(await returnsForm()) });
    expect(again.id).toBe(formId);
    expect(((await t.call(t.cookieA, "/api/desk/forms")).body.forms as Array<any>)[0].links["Full name"]).toBe("customer.name");
  });
});

describe("fill from the ticket with no model call, and say where each value came from (task 115)", () => {
  let conv = 0;
  it("copies each value from its place and reports it; a model server, if one were set, is never called", async () => {
    conv = (await t.mailIn({ from: "Ana Reis <ana.form@example.com>", subject: "Return", text: "I would like to return order 5512." })).body.conversationId;
    await new Promise((r) => setTimeout(r, 150));
    const lookup = ((await t.call(t.cookieA, `/api/desk/conversations/${conv}`)).body.actions as Array<any>)[0];
    await post(`/api/desk/actions/${lookup.id}/approve`, {});
    const cid = (await t.rowsA(`SELECT id FROM customers WHERE email = 'ana.form@example.com'`))[0].id;
    await post(`/api/desk/customers/${cid}/fields`, { values: { refund_method: "Store credit" } });

    const { setModelFetchForTests } = await import("../src/server/model");
    process.env.ANTHROPIC_API_KEY = "made-up-key-for-a-fake-server"; let modelCalls = 0;
    setModelFetchForTests((async () => { modelCalls++; return new Response("{}", { status: 500 }); }) as typeof fetch);
    let out: any;
    try { out = await post(`/api/desk/forms/${formId}/preview`, { conversationId: conv, typed: { "Refund amount": "89.00", "Reason for return": "Too small", "Item unused": "yes" } }); }
    finally { delete process.env.ANTHROPIC_API_KEY; setModelFetchForTests(null); }
    expect(modelCalls).toBe(0);
    expect(out.ok).toBe(true); expect(out.missing).toEqual([]);
    expect(out.filename).toBe(`returns-v2-ticket-${conv}.pdf`);
    const today = new Date().toISOString().slice(0, 10);
    expect(out.filled).toEqual([
      { blank: "Full name", value: "Ana Reis", from: "the customer's name on file" }, { blank: "Email", value: "ana.form@example.com", from: "the customer's email on file" },
      { blank: "Order number", value: "5512", from: "the order looked up on this ticket" }, { blank: "Order date", value: "2027-01-04", from: "the order looked up on this ticket" },
      { blank: "Refund amount", value: "89.00", from: "typed by Maya" }, { blank: "Reason for return", value: "Too small", from: "typed by Maya" },
      { blank: "Date", value: today, from: "today's date in your time zone" }, { blank: "Item unused", value: "yes", from: "typed by Maya" },
      { blank: "Refund to", value: "Store credit", from: 'the customer field "Refund method"' }]);
    const pdf = await read(new Uint8Array(Buffer.from(out.pdfBase64, "base64")));
    expect([pdf.text("Full name"), pdf.text("Email"), pdf.text("Order number"), pdf.text("Order date"), pdf.text("Refund amount"), pdf.text("Reason for return"), pdf.text("Date")]).toEqual(["Ana Reis", "ana.form@example.com", "5512", "2027-01-04", "89.00", "Too small", today]);
    expect(pdf.ticked("Item unused")).toBe(true); expect(pdf.chosen("Refund to")).toEqual(["Store credit"]);
    const logged = (await t.rowsA(`SELECT detail FROM audit WHERE conversation_id = $1 AND action = 'form_filled' ORDER BY id DESC LIMIT 1`, [conv]))[0].detail;
    expect(logged.filled.find((f: any) => f.blank === "Order number").from).toBe("the order looked up on this ticket");
  });

  it("the uploaded form itself is never changed by filling it", async () => {
    const stored = await read(new Uint8Array((await t.rowsA(`SELECT pdf FROM forms WHERE id = $1`, [formId]))[0].pdf));
    expect(stored.text("Full name")).toBeNull(); expect(stored.ticked("Item unused")).toBe(false);
  });
});

describe("a missing value is asked for, never guessed (task 116)", () => {
  it("a blank with nothing on file stays blank and is listed with the reason", async () => {
    const conv = (await t.mailIn({ from: "noname@example.com", text: "I want to return something. My order was around January, maybe 5500 or so, it cost about 90." })).body.conversationId;
    const out = await post(`/api/desk/forms/${formId}/preview`, { conversationId: conv, typed: {} });
    expect(out.ok).toBe(true);
    expect(out.filled.map((f: any) => f.blank)).toEqual(["Email", "Date"]);
    expect(out.missing).toEqual([
      { blank: "Full name", why: "nothing on file for: The customer's name" },
      { blank: "Order number", why: "nothing on file for: Order number (from the order looked up on this ticket)" },
      { blank: "Order date", why: "nothing on file for: Order date (looked up)" },
      { blank: "Refund amount", why: "nothing was typed for it" }, { blank: "Reason for return", why: "nothing was typed for it" }, { blank: "Item unused", why: "nothing was typed for it" },
      { blank: "Refund to", why: 'nothing on file for: Customer field: Refund method' }]);
    const pdf = await read(new Uint8Array(Buffer.from(out.pdfBase64, "base64")));
    // The customer's guesses in the message ("5500 or so", "about 90") are nowhere in the form.
    expect([pdf.text("Full name"), pdf.text("Order number"), pdf.text("Order date"), pdf.text("Refund amount"), pdf.text("Reason for return")]).toEqual([null, null, null, null, null]);
    expect(pdf.ticked("Item unused")).toBe(false); expect(pdf.chosen("Refund to")).toEqual([]);
  });

  it("a value that does not fit its blank is left out and said, and a blank that was never linked is listed as not linked", async () => {
    const conv = (await t.mailIn({ from: "Bo Fit <fit@example.com>", text: "Return please." })).body.conversationId;
    const cid = (await t.rowsA(`SELECT id FROM customers WHERE email = 'fit@example.com'`))[0].id;
    await post(`/api/desk/customers/${cid}/fields`, { values: { refund_method: "Card" } });
    const out = await post(`/api/desk/forms/${formId}/preview`, { conversationId: conv, typed: { "Item unused": "probably", "Refund amount": "10", "Reason for return": "x" } });
    expect(out.missing.find((m: any) => m.blank === "Item unused").why).toBe('"probably" is neither yes nor no');
    expect(out.filled.find((f: any) => f.blank === "Refund to").value).toBe("Card");
    const links = ((await t.call(t.cookieA, "/api/desk/forms")).body.forms as Array<any>)[0].links;
    await post(`/api/desk/forms/${formId}/links`, { links: { ...links, Date: "" } });
    expect((await post(`/api/desk/forms/${formId}/preview`, { conversationId: conv, typed: {} })).missing).toContainEqual({ blank: "Date", why: "not linked to anything" });
    await post(`/api/desk/forms/${formId}/links`, { links });
  });

  it("a blank a person should type stays blank when nothing is typed, whatever else is on file; a choice the form does not offer is said", async () => {
    const conv = (await t.mailIn({ from: "Ada Blank <blank@example.com>", text: "Return please." })).body.conversationId;
    const links = ((await t.call(t.cookieA, "/api/desk/forms")).body.forms as Array<any>)[0].links;
    await post(`/api/desk/forms/${formId}/links`, { links: { ...links, "Refund to": "ask" } });
    const out = await post(`/api/desk/forms/${formId}/preview`, { conversationId: conv, typed: { "Refund to": "Gold bars" } });
    await post(`/api/desk/forms/${formId}/links`, { links });
    expect(out.missing).toContainEqual({ blank: "Reason for return", why: "nothing was typed for it" });
    expect((await read(new Uint8Array(Buffer.from(out.pdfBase64, "base64")))).text("Reason for return")).toBeNull();
    expect(out.missing).toContainEqual({ blank: "Refund to", why: '"Gold bars" is not one of the form\'s choices (Card, Store credit)' });
  });

  it("an order is only a fact after a person approved looking it up: one named by the customer but not looked up is not used", async () => {
    const conv = (await t.mailIn({ from: "notlooked@example.com", text: "Please refund order 5512." })).body.conversationId;
    await new Promise((r) => setTimeout(r, 150));
    expect(((await t.call(t.cookieA, `/api/desk/conversations/${conv}`)).body.actions as Array<any>)[0].status).toBe("proposed");
    const out = await post(`/api/desk/forms/${formId}/preview`, { conversationId: conv, typed: {} });
    expect(out.missing.map((m: any) => m.blank)).toContain("Order number");
  });
});

describe("the filled form is attached to a reply and held for a yes (task 117)", () => {
  it("attaching makes a draft with the form on it; nothing is sent until a person presses Send, and then the form goes with it", async () => {
    const conv = (await t.rowsA(`SELECT id FROM conversations WHERE visitor_email = 'ana.form@example.com'`))[0].id;
    calls = [];
    const out = await post(`/api/desk/forms/${formId}/attach`, { conversationId: conv, typed: { "Refund amount": "89.00", "Reason for return": "Too small", "Item unused": "yes" }, body: "Hi Ana, your returns form is attached. Please sign it and send it back." });
    expect(out.ok).toBe(true); expect(out.missing).toEqual([]);
    expect(calls).toEqual([]);
    const d = ((await t.call(t.cookieA, `/api/desk/conversations/${conv}`)).body.drafts as Array<any>).find((x) => x.id === out.draftId);
    expect(d.files.map((f: any) => f.filename)).toEqual([`returns-v2-ticket-${conv}.pdf`]);
    expect((await t.rowsA(`SELECT approved_by, status FROM drafts WHERE id = $1`, [out.draftId]))[0]).toEqual({ approved_by: null, status: "waiting" });
    expect((await post(`/api/desk/drafts/${out.draftId}/send`, {})).sent).toBe(true);
    expect(calls.length).toBe(1);
    expect(calls[0].to).toBe("ana.form@example.com");
    const sent = await read(new Uint8Array(calls[0].attachments![0].content));
    expect(sent.text("Full name")).toBe("Ana Reis"); expect(sent.text("Refund amount")).toBe("89.00");
    const last = ((await t.call(t.cookieA, `/api/desk/conversations/${conv}`)).body.messages as Array<any>).at(-1);
    expect(last.files.map((f: any) => f.filename)).toEqual([`returns-v2-ticket-${conv}.pdf`]);
  });

  it("a form with blanks still empty can be attached, with the list of what is missing given to the person; a form cannot go on a text", async () => {
    const conv = (await t.rowsA(`SELECT id FROM conversations WHERE visitor_email = 'noname@example.com'`))[0].id;
    const out = await post(`/api/desk/forms/${formId}/attach`, { conversationId: conv, typed: {} });
    expect(out.ok).toBe(true); expect(out.missing.length).toBe(7);
    await t.textIn({ From: "+12025550186", Body: "Can I return something?" });
    const text = (await t.rowsA(`SELECT id FROM conversations WHERE visitor_key = '+12025550186'`))[0].id;
    expect((await post(`/api/desk/forms/${formId}/attach`, { conversationId: text, typed: {} })).why).toBe("A form can only be attached to an email reply.");
    expect((await post(`/api/desk/forms/${formId}/attach`, { conversationId: conv, typed: {} }, t.cookieB)).ok).toBe(false);
    expect((await post(`/api/desk/forms/999/attach`, { conversationId: conv, typed: {} })).ok).toBe(false);
  });

  it("a letter the form's font cannot write is listed as missing with the reason, the rest of the form is still filled, and accents it can write go in", async () => {
    const conv = (await t.mailIn({ from: "Zoë Glyph <glyph@example.com>", text: "Return please." })).body.conversationId;
    const fill = async (reason: string) => post(`/api/desk/forms/${formId}/preview`, { conversationId: conv, typed: { "Reason for return": reason, "Refund amount": "1", "Item unused": "no" } });
    const polish = await fill("Za ma\u0142y kask");
    expect(polish.ok).toBe(true);
    expect(polish.missing.find((m: any) => m.blank === "Reason for return").why).toBe('the form\'s font cannot write "\u0142"; type it without that character');
    expect(polish.filled.map((f: any) => f.blank)).toEqual(expect.arrayContaining(["Full name", "Refund amount", "Item unused"]));
    expect((await fill("Too small \u{1F600}")).missing.find((m: any) => m.blank === "Reason for return").why).toMatch(/cannot write/);
    const fine = await fill("Est\u00e1 pequeno");
    expect(fine.missing.some((m: any) => m.blank === "Reason for return")).toBe(false);
    const pdf = await read(new Uint8Array(Buffer.from(fine.pdfBase64, "base64")));
    expect(pdf.text("Reason for return")).toBe("Est\u00e1 pequeno"); expect(pdf.text("Full name")).toBe("Zo\u00eb Glyph"); expect(pdf.ticked("Item unused")).toBe(false);
  });
});
