/**
 * Form filling inside a support reply. The business uploads its own PDF form once and says, once, which fact goes in
 * which blank. After that a form is filled from what is already on the ticket, with NO model call: every value is
 * copied from a named place, and the report says which. A blank with no value stays blank and is listed. Nothing is
 * guessed. The filled form is attached to a draft reply, which waits for a person's yes like any other.
 */
import { PDFCheckBox, PDFDocument, PDFDropdown, PDFRadioGroup, PDFTextField, StandardFonts } from "pdf-lib";
import { withAccount, type Q, type Row } from "./db";
import { auditIn } from "./audit";
import { lastCustomerMessageId } from "./conversations";
import { safeFilename } from "./emailParse";
import { fieldDefs } from "./fields";
import { localParts } from "./hours";
import { settingsIn } from "./settings";
import type { Staff } from "./auth";

export type Blank = { name: string; kind: "text" | "tick" | "choice"; options?: string[] };
export const MAX_FORM_BYTES = 5_000_000;

/** Read a PDF form's blanks. A PDF with no form fields (a scan, or a document made to be printed) cannot be filled. */
export async function blanksOf(bytes: Uint8Array): Promise<Blank[]> {
  let pdf: PDFDocument;
  try { pdf = await PDFDocument.load(bytes); } catch (e) { throw new Error(/encrypt/i.test(String((e as Error).message)) ? "That PDF is locked with a password, so it cannot be filled." : "That file could not be read as a PDF."); }
  const blanks: Blank[] = [];
  for (const f of pdf.getForm().getFields()) {
    const name = f.getName();
    if (f instanceof PDFTextField) blanks.push({ name, kind: "text" });
    else if (f instanceof PDFCheckBox) blanks.push({ name, kind: "tick" });
    else if (f instanceof PDFDropdown || f instanceof PDFRadioGroup) blanks.push({ name, kind: "choice", options: f.getOptions() });
  }
  if (!blanks.length) throw new Error("That PDF has no blanks that can be filled. A scanned form, or one made only to be printed, has none.");
  return blanks;
}

export async function saveForm(staff: Staff, name: string, filename: string, bytes: Uint8Array): Promise<{ ok: boolean; why?: string; id?: number; blanks?: Blank[] }> {
  const title = String(name ?? "").trim().slice(0, 80);
  if (!title) return { ok: false, why: "Give the form a name." };
  if (bytes.byteLength > MAX_FORM_BYTES) return { ok: false, why: `That file is too large. The limit is ${MAX_FORM_BYTES / 1_000_000} MB.` };
  let blanks: Blank[];
  try { blanks = await blanksOf(bytes); } catch (e) { return { ok: false, why: (e as Error).message }; }
  return withAccount(staff.accountId, async (q) => {
    // Uploading a new copy of a form keeps the links for blanks that are still there.
    const had = (await q.query<{ id: number; links: Record<string, string> }>(`SELECT id, links FROM forms WHERE name = $1`, [title])).rows[0];
    const links = Object.fromEntries(Object.entries(had?.links ?? {}).filter(([b]) => blanks.some((x) => x.name === b)));
    const id = had
      ? (await q.query<{ id: number }>(`UPDATE forms SET filename = $2, pdf = $3, blanks = $4, links = $5 WHERE id = $1 RETURNING id`, [had.id, safeFilename(filename), Buffer.from(bytes), JSON.stringify(blanks), JSON.stringify(links)])).rows[0].id
      : (await q.query<{ id: number }>(`INSERT INTO forms (account_id, name, filename, pdf, blanks) VALUES ($1,$2,$3,$4,$5) RETURNING id`, [staff.accountId, title, safeFilename(filename), Buffer.from(bytes), JSON.stringify(blanks)])).rows[0].id;
    await auditIn(q, staff.accountId, { kind: "person", userId: staff.userId }, "form_saved", null, { formId: id, blanks: blanks.length });
    return { ok: true, id, blanks };
  });
}

export type Source = { key: string; label: string };
/** The places a value can come from. `ask` means a person types it when the form is filled. */
export async function sourcesIn(q: Q): Promise<Source[]> {
  return [
    { key: "customer.name", label: "The customer's name" }, { key: "customer.first_name", label: "The customer's first name" }, { key: "customer.email", label: "The customer's email" },
    { key: "customer.phone", label: "The customer's phone" }, { key: "customer.address", label: "The customer's address" },
    ...(await fieldDefs(q)).map((f) => ({ key: `field.${f.key}`, label: `Customer field: ${f.label}` })),
    { key: "ticket.number", label: "The ticket number" }, { key: "ticket.subject", label: "The ticket's subject" }, { key: "today", label: "Today's date" },
    { key: "order.number", label: "Order number (from the order looked up on this ticket)" }, { key: "order.status", label: "Order status (looked up)" }, { key: "order.total", label: "Order total (looked up)" }, { key: "order.placed", label: "Order date (looked up)" },
    { key: "business.name", label: "Your business name" }, { key: "agent.name", label: "The name of the person filling the form" },
    { key: "ask", label: "Typed by a person each time" },
  ];
}

export async function listForms(staff: Staff) {
  return withAccount(staff.accountId, async (q) => ({ forms: (await q.query(`SELECT id, name, filename, blanks, links FROM forms ORDER BY name`)).rows, sources: await sourcesIn(q) }));
}

/** Say once which fact goes in which blank. A blank left out is not linked and will be listed as such when filling. */
export async function linkForm(staff: Staff, formId: number, links: Record<string, unknown>): Promise<{ ok: boolean; why?: string }> {
  return withAccount(staff.accountId, async (q) => {
    const f = (await q.query<{ blanks: Blank[] }>(`SELECT blanks FROM forms WHERE id = $1`, [formId])).rows[0];
    if (!f) return { ok: false, why: "There is no such form." };
    const known = new Set((await sourcesIn(q)).map((s) => s.key)), clean: Record<string, string> = {};
    for (const [blank, source] of Object.entries(links ?? {})) {
      if (!f.blanks.some((b) => b.name === blank)) return { ok: false, why: `The form has no blank called "${blank}".` };
      if (source == null || source === "") continue;
      if (!known.has(String(source))) return { ok: false, why: `"${source}" is not a place a value can come from.` };
      clean[blank] = String(source);
    }
    await q.query(`UPDATE forms SET links = $2 WHERE id = $1`, [formId, JSON.stringify(clean)]);
    await auditIn(q, staff.accountId, { kind: "person", userId: staff.userId }, "form_saved", null, { formId, linked: Object.keys(clean).length });
    return { ok: true };
  });
}

export type Filled = { blank: string; value: string; from: string };
export type Unfilled = { blank: string; why: string };
export type FillResult = { ok: boolean; why?: string; pdf?: Uint8Array; filename?: string; filled?: Filled[]; missing?: Unfilled[] };

/** The facts on a ticket, each with the place it came from. Only facts that are actually on file are returned. */
async function factsFor(q: Q, staff: Staff, c: Row): Promise<Map<string, { value: string; from: string }>> {
  const facts = new Map<string, { value: string; from: string }>();
  const put = (key: string, value: unknown, from: string) => { const v = value == null ? "" : String(value).trim(); if (v) facts.set(key, { value: v, from }); };
  const customer = c.customer_id ? (await q.query(`SELECT * FROM customers WHERE id = $1`, [c.customer_id])).rows[0] : null;
  const name = customer?.name ?? c.visitor_name;
  put("customer.name", name, "the customer's name on file"); put("customer.first_name", name ? String(name).split(/\s+/)[0] : null, "the customer's name on file");
  put("customer.email", customer?.email ?? c.visitor_email, "the customer's email on file"); put("customer.phone", customer?.phone ?? c.visitor_phone, "the customer's phone on file");
  put("customer.address", customer?.fields?.address, "the customer's address on file");
  for (const d of await fieldDefs(q)) put(`field.${d.key}`, customer?.fields?.[d.key], `the customer field "${d.label}"`);
  put("ticket.number", c.id, "this ticket's number"); put("ticket.subject", c.subject, "this ticket's subject");
  put("today", localParts(new Date(), (await settingsIn(q)).timezone).date, "today's date in your time zone");
  put("business.name", staff.accountName, "your business name"); put("agent.name", staff.name, "the person filling the form");
  // An order is only a fact here if a person approved looking it up on this ticket and it was found.
  const order = (await q.query(`SELECT result FROM action_runs WHERE conversation_id = $1 AND action = 'lookup_order' AND status = 'done' AND (result->>'found')::boolean ORDER BY id DESC LIMIT 1`, [c.id])).rows[0]?.result?.order;
  if (order) { put("order.number", order.number, "the order looked up on this ticket"); put("order.status", order.status, "the order looked up on this ticket"); put("order.total", order.total != null ? Number(order.total).toFixed(2) : null, "the order looked up on this ticket"); put("order.placed", order.placedAt ? String(order.placedAt).slice(0, 10) : null, "the order looked up on this ticket"); }
  return facts;
}

const YES = /^(yes|y|true|1|x|on)$/i, NO = /^(no|n|false|0|off)$/i;

/** Fill a form for a ticket. `typed` holds what a person typed for blanks linked to "Typed by a person". No model is called. */
export async function fillForm(staff: Staff, formId: number, conversationId: number, typed: Record<string, unknown> = {}): Promise<FillResult> {
  const ctx = await withAccount(staff.accountId, async (q) => {
    const form = (await q.query(`SELECT * FROM forms WHERE id = $1`, [formId])).rows[0];
    const c = (await q.query(`SELECT * FROM conversations WHERE id = $1`, [conversationId])).rows[0];
    return form && c ? { form, c, facts: await factsFor(q, staff, c), labels: new Map((await sourcesIn(q)).map((s) => [s.key, s.label])) } : null;
  });
  if (!ctx) return { ok: false, why: "That form or conversation does not exist." };
  const { form, facts, labels } = ctx;
  const pdf = await PDFDocument.load(new Uint8Array(form.pdf)), pf = pdf.getForm();
  // A PDF form draws its values in a basic font. A letter outside that font's alphabet cannot be written, so each
  // value is tried first and a value that will not fit is listed, not forced in.
  const basic = await pdf.embedFont(StandardFonts.Helvetica);
  const cannotWrite = (value: string): string | null => { try { basic.encodeText(value); return null; } catch (e) { return /"(.+?)"/.exec(String((e as Error).message))?.[1] || "a character"; } };
  const filled: Filled[] = [], missing: Unfilled[] = [];
  for (const blank of form.blanks as Blank[]) {
    const source = (form.links as Record<string, string>)[blank.name];
    if (!source) { missing.push({ blank: blank.name, why: "not linked to anything" }); continue; }
    const got = source === "ask"
      ? (String(typed[blank.name] ?? "").trim() ? { value: String(typed[blank.name]).trim().slice(0, 1000), from: `typed by ${staff.name}` } : null)
      : facts.get(source) ?? null;
    if (!got) { missing.push({ blank: blank.name, why: source === "ask" ? "nothing was typed for it" : `nothing on file for: ${labels.get(source) ?? source}` }); continue; }
    try {
      if (blank.kind === "text") {
        const bad = cannotWrite(got.value);
        if (bad != null) { missing.push({ blank: blank.name, why: `the form's font cannot write ${bad.trim() ? `"${bad}"` : "one of its characters (an emoji, perhaps)"}; type it without that character` }); continue; }
        pf.getTextField(blank.name).setText(got.value);
      }
      else if (blank.kind === "tick") {
        if (YES.test(got.value)) pf.getCheckBox(blank.name).check(); else if (NO.test(got.value)) pf.getCheckBox(blank.name).uncheck();
        else { missing.push({ blank: blank.name, why: `"${got.value}" is neither yes nor no` }); continue; }
      } else {
        const option = (blank.options ?? []).find((o) => o.toLowerCase() === got.value.toLowerCase());
        if (!option) { missing.push({ blank: blank.name, why: `"${got.value}" is not one of the form's choices (${(blank.options ?? []).join(", ")})` }); continue; }
        const field = pf.getField(blank.name);
        if (field instanceof PDFDropdown) field.select(option); else if (field instanceof PDFRadioGroup) field.select(option);
      }
      filled.push({ blank: blank.name, value: got.value, from: got.from });
    } catch (e) { missing.push({ blank: blank.name, why: `the value could not be written (${String((e as Error).message).slice(0, 80)})` }); }
  }
  let bytes: Uint8Array;
  try { bytes = await pdf.save(); } catch (e) {
    // The form's own font cannot draw some character (a letter outside its alphabet, say). Say so; do not send a broken file.
    return { ok: false, why: `The form could not be saved with those values: ${String((e as Error).message).slice(0, 160)}. Check for letters the form's font does not have.`, filled, missing };
  }
  await withAccount(staff.accountId, (q) => auditIn(q, staff.accountId, { kind: "person", userId: staff.userId }, "form_filled", conversationId, { formId, filled: filled.map((f) => ({ blank: f.blank, from: f.from })), missing: missing.map((m) => m.blank) }));
  return { ok: true, pdf: bytes, filename: String(form.filename).replace(/\.pdf$/i, "") + `-ticket-${conversationId}.pdf`, filled, missing };
}

/** Fill the form and attach it to a new draft reply on the ticket. The draft waits for a yes; nothing is sent here. */
export async function attachFilled(staff: Staff, formId: number, conversationId: number, typed: Record<string, unknown>, body?: string): Promise<{ ok: boolean; why?: string; draftId?: number; filled?: Filled[]; missing?: Unfilled[] }> {
  const out = await fillForm(staff, formId, conversationId, typed);
  if (!out.ok || !out.pdf) return { ok: false, why: out.why, filled: out.filled, missing: out.missing };
  return withAccount(staff.accountId, async (q) => {
    const c = (await q.query(`SELECT channel FROM conversations WHERE id = $1`, [conversationId])).rows[0];
    if (c?.channel !== "email") return { ok: false, why: "A form can only be attached to an email reply." };
    const text = String(body ?? "").trim() || "Please find the form attached.";
    const draftId = (await q.query<{ id: number }>(`INSERT INTO drafts (account_id, conversation_id, in_reply_to, body, made_by) VALUES ($1,$2,$3,$4,'person') RETURNING id`, [staff.accountId, conversationId, await lastCustomerMessageId(q, conversationId), text])).rows[0].id;
    await q.query(`INSERT INTO attachments (account_id, conversation_id, draft_id, filename, mime, size, content) VALUES ($1,$2,$3,$4,'application/pdf',$5,$6)`, [staff.accountId, conversationId, draftId, out.filename, out.pdf!.byteLength, Buffer.from(out.pdf!)]);
    return { ok: true, draftId, filled: out.filled, missing: out.missing };
  });
}
