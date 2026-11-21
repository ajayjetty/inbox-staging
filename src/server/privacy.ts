/**
 * Privacy tools: hiding card and ID numbers before they are stored or shown to a model, keeping conversations only
 * as long as the account says, deleting everything held about one person, and exporting it.
 *
 * None of this makes an install compliant with any law by itself. See docs/privacy.md for what it does and does not do.
 */
import crypto from "node:crypto";
import { withAccount, type Q } from "./db";
import { auditIn, blankAuditRows } from "./audit";
import { ENV } from "./env";
import { phoneKey } from "./phone";
import type { Staff } from "./auth";

/** The check digit rule payment cards follow. Most random runs of digits fail it, which keeps false alarms down. */
export function luhnOk(digits: string): boolean {
  let sum = 0, alt = false;
  for (let i = digits.length - 1; i >= 0; i--) { let d = digits.charCodeAt(i) - 48; if (alt) { d *= 2; if (d > 9) d -= 9; } sum += d; alt = !alt; }
  return digits.length >= 13 && sum % 10 === 0;
}
/** The check international bank account numbers follow. */
export function ibanOk(raw: string): boolean {
  const s = raw.replace(/\s+/g, "").toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(s)) return false;
  const moved = s.slice(4) + s.slice(0, 4);
  let rem = 0;
  for (const ch of moved) { const v = ch >= "A" ? String(ch.charCodeAt(0) - 55) : ch; for (const d of v) rem = (rem * 10 + Number(d)) % 97; }
  return rem === 1;
}
export const REMOVED = { card: "[card number removed]", id: "[ID number removed]", bank: "[bank account removed]", code: "[security code removed]" };

/**
 * Take card numbers, bank account numbers, United States social security numbers and card security codes out of a
 * text. Narrow on purpose: an order number or a phone number is left alone. Returns the text and what was removed.
 */
export function redact(text: string): { text: string; removed: string[] } {
  const removed: string[] = [];
  let out = String(text ?? "");
  out = out.replace(/\b(?:\d[ -]?){12,18}\d\b/g, (m) => { const digits = m.replace(/\D/g, ""); if (digits.length >= 13 && digits.length <= 19 && luhnOk(digits)) { removed.push("card"); return REMOVED.card; } return m; });
  out = out.replace(/\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]){11,30}\b/gi, (m) => {
    // The run may have swallowed ordinary words after the number: try it whole, then cut back a word at a time.
    for (let end = m.length; end > 14; end = m.lastIndexOf(" ", end - 1)) { if (ibanOk(m.slice(0, end))) { removed.push("bank"); return REMOVED.bank + m.slice(end); } if (m.lastIndexOf(" ", end - 1) < 0) break; }
    return m;
  });
  out = out.replace(/\b(?!000|666|9\d\d)\d{3}-(?!00)\d{2}-(?!0000)\d{4}\b/g, () => { removed.push("id"); return REMOVED.id; });
  out = out.replace(/\b(cvv2?|cvc2?|security code|card code)\b(\s*(?:is|:|=|number)?\s*)\d{3,4}\b/gi, (_m, word: string, gap: string) => { removed.push("code"); return `${word}${gap}${REMOVED.code}`; });
  return { text: out, removed };
}

const addressHash = (accountId: number, channel: string, address: string): string => crypto.createHmac("sha256", ENV.secret).update(`suppress:${accountId}:${channel}:${address}`).digest("hex");
/**
 * A one-way mark that an address asked not to be contacted. It outlives the deletion of the person's data: the
 * address itself is gone, but if it ever turns up again it still cannot be written to.
 */
export async function suppress(q: Q, accountId: number, channel: "email" | "text", address: string): Promise<void> {
  const key = channel === "email" ? address.trim().toLowerCase() : phoneKey(address);
  if (key) await q.query(`INSERT INTO suppressions (account_id, channel, address_hash) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`, [accountId, channel, addressHash(accountId, channel, key)]);
}
export async function suppressed(q: Q, accountId: number): Promise<{ hasEmail(v: unknown): boolean; hasLine(v: unknown): boolean }> {
  const rows = (await q.query<{ channel: string; address_hash: string }>(`SELECT channel, address_hash FROM suppressions`)).rows;
  const set = new Set(rows.map((r) => `${r.channel}:${r.address_hash}`));
  return { hasEmail: (v) => !!set.size && set.has(`email:${addressHash(accountId, "email", String(v ?? "").trim().toLowerCase())}`), hasLine: (v) => !!set.size && set.has(`text:${addressHash(accountId, "text", phoneKey(String(v ?? "")))}`) };
}

const TICKET_TABLES = ["attachments", "notes", "conversation_tags", "action_runs", "routing_log", "email_ids", "answer_reviews", "alerts", "reply_claims", "drafts", "messages"] as const;

/** Delete conversations and everything hanging off them. The audit rows about them are blanked, not removed. */
export async function deleteConversations(q: Q, ids: number[]): Promise<{ counts: Record<string, number>; auditRows: number[] }> {
  const counts: Record<string, number> = {};
  if (!ids.length) return { counts, auditRows: [] };
  await q.query(`UPDATE conversations SET merged_into = NULL WHERE merged_into = ANY($1::int[])`, [ids]);
  await q.query(`UPDATE model_calls SET conversation_id = NULL WHERE conversation_id = ANY($1::int[])`, [ids]);
  await q.query(`DELETE FROM merges WHERE kind = 'ticket' AND (from_id = ANY($1::int[]) OR into_id = ANY($1::int[]))`, [ids]);
  for (const t of TICKET_TABLES) counts[t] = (await q.query(`DELETE FROM ${t} WHERE conversation_id = ANY($1::int[]) RETURNING id`, [ids])).rows.length;
  counts.conversations = (await q.query(`DELETE FROM conversations WHERE id = ANY($1::int[]) RETURNING id`, [ids])).rows.length;
  return { counts, auditRows: await blankAuditRows(q, ids) };
}

/**
 * Retention: conversations that are solved or closed and have had no message for longer than the account keeps
 * them are deleted. An open conversation is never deleted, however old. Returns how many went.
 */
export async function applyRetention(accountId: number, now: Date): Promise<{ deleted: number; days: number | null }> {
  return withAccount(accountId, async (q) => {
    const days = (await q.query<{ retention_days: number | null }>(`SELECT retention_days FROM account_settings LIMIT 1`)).rows[0]?.retention_days ?? null;
    if (!days) return { deleted: 0, days };
    const ids = (await q.query<{ id: number }>(`SELECT id FROM conversations WHERE status IN ('solved','closed') AND last_message_at < $1 ORDER BY id LIMIT 500`, [new Date(now.getTime() - days * 86400_000)])).rows.map((r) => r.id);
    if (!ids.length) return { deleted: 0, days };
    const out = await deleteConversations(q, ids);
    await auditIn(q, accountId, { kind: "system" }, "retention_deleted", null, { olderThanDays: days, conversations: out.counts.conversations, messages: out.counts.messages, auditRows: out.auditRows });
    return { deleted: out.counts.conversations, days };
  });
}
export async function saveRetention(staff: Staff, days: unknown): Promise<{ ok: boolean; why?: string; days: number | null }> {
  const n = days == null || days === "" ? null : Math.round(Number(days));
  if (n != null && !(n >= 1 && n <= 3650)) return { ok: false, why: "Keep conversations for between 1 day and 10 years, or leave it empty to keep them until you delete them.", days: null };
  await withAccount(staff.accountId, async (q) => {
    await q.query(`INSERT INTO account_settings (account_id, retention_days) VALUES ($1,$2) ON CONFLICT (account_id) DO UPDATE SET retention_days = excluded.retention_days`, [staff.accountId, n]);
    await auditIn(q, staff.accountId, { kind: "person", userId: staff.userId }, "settings_saved", null, { retentionDays: n });
  });
  return { ok: true, days: n };
}

async function personRows(q: Q, customerId: number) {
  const c = (await q.query(`SELECT * FROM customers WHERE id = $1`, [customerId])).rows[0];
  if (!c) return null;
  const also = (await q.query(`SELECT * FROM customers WHERE merged_into = $1`, [customerId])).rows;
  const all = [c, ...also];
  const conversations = (await q.query(`SELECT * FROM conversations WHERE customer_id = ANY($1::int[]) ORDER BY id`, [all.map((x) => x.id)])).rows;
  const emails = [...new Set(all.map((x) => x.email).filter(Boolean))] as string[], phones = [...new Set(all.map((x) => x.phone).filter(Boolean))] as string[];
  return { c, all, conversations, emails, phones };
}

/** Everything held about one person, as one document they can be given. */
export async function exportPerson(staff: Staff, customerId: number): Promise<Record<string, unknown> | null> {
  return withAccount(staff.accountId, async (q) => {
    const p = await personRows(q, customerId);
    if (!p) return null;
    const ids = p.conversations.map((c) => c.id);
    const messages = ids.length ? (await q.query(`SELECT conversation_id, sender, body, full_body, cc, created_at FROM messages WHERE conversation_id = ANY($1::int[]) ORDER BY id`, [ids])).rows : [];
    const notes = ids.length ? (await q.query(`SELECT conversation_id, author, body, created_at FROM notes WHERE conversation_id = ANY($1::int[]) ORDER BY id`, [ids])).rows : [];
    const files = ids.length ? (await q.query(`SELECT conversation_id, filename, mime, size FROM attachments WHERE conversation_id = ANY($1::int[]) ORDER BY id`, [ids])).rows : [];
    const addresses = [...p.emails, ...p.phones];
    const consents = addresses.length ? (await q.query(`SELECT channel, address, how, words, given_at, revoked_at, revoked_how FROM consents WHERE address = ANY($1::text[]) ORDER BY id`, [addresses])).rows : [];
    await auditIn(q, staff.accountId, { kind: "person", userId: staff.userId }, "person_exported", null, { customerId });
    return {
      about: "Everything this desk holds about one person, exported on request.", exportedAt: new Date().toISOString(),
      person: p.all.map((x) => ({ name: x.name, email: x.email, phone: x.phone, timeZone: x.timezone, fields: x.fields, askedNotToBeEmailed: x.opt_out_email, askedNotToBeTexted: x.opt_out_text, emailBounced: x.email_bounced, firstSeen: x.created_at })),
      recordsOfAgreement: consents,
      conversations: p.conversations.map((c) => ({ ticket: c.id, channel: c.channel, subject: c.subject, status: c.status, started: c.created_at, rating: c.csat,
        messages: messages.filter((m) => m.conversation_id === c.id).map((m) => ({ from: m.sender === "customer" ? "them" : m.sender === "ai" ? "our AI" : m.sender === "person" ? "our team" : "note by the desk", at: m.created_at, text: m.full_body ?? m.body, copied: m.cc })),
        internalNotes: notes.filter((n) => n.conversation_id === c.id).map((n) => ({ by: n.author, at: n.created_at, text: n.body })),
        files: files.filter((f) => f.conversation_id === c.id).map((f) => ({ name: f.filename, kind: f.mime, bytes: f.size })) })),
    };
  });
}

/**
 * Delete everything held about one person, in every table, and say what was deleted. One thing is kept on purpose:
 * if they had asked not to be contacted, a one-way mark of that address stays, so the request survives the deletion.
 */
export async function erasePerson(staff: Staff, customerId: number): Promise<{ ok: boolean; why?: string; receipt?: Record<string, unknown> }> {
  return withAccount(staff.accountId, async (q) => {
    const p = await personRows(q, customerId);
    if (!p) return { ok: false, why: "There is no such customer." };
    if (p.c.merged_into) return { ok: false, why: "This customer was merged into another. Delete that one instead." };
    let kept = 0;
    for (const x of p.all) {
      if (x.opt_out_email && x.email) { await suppress(q, staff.accountId, "email", x.email); kept++; }
      if (x.opt_out_text && x.phone) { await suppress(q, staff.accountId, "text", x.phone); kept++; }
    }
    const out = await deleteConversations(q, p.conversations.map((c) => c.id));
    const addresses = [...p.emails, ...p.phones], counts = out.counts;
    const del = async (name: string, sql: string, params: unknown[]) => { counts[name] = (await q.query(`${sql} RETURNING id`, params)).rows.length; };
    await del("consents", `DELETE FROM consents WHERE address = ANY($1::text[])`, [addresses]);
    await del("channel_optouts", `DELETE FROM channel_optouts WHERE address = ANY($1::text[])`, [addresses]);
    await del("outbox", `DELETE FROM outbox WHERE lower(recipient) = ANY($1::text[]) OR EXISTS (SELECT 1 FROM unnest(coalesce(cc, '{}')) x WHERE lower(x) = ANY($1::text[]))`, [addresses.map((a) => a.toLowerCase())]);
    await del("sent_messages", `DELETE FROM sent_messages WHERE lower(recipient) = ANY($1::text[])`, [addresses.map((a) => a.toLowerCase())]);
    await q.query(`DELETE FROM merges WHERE kind = 'customer' AND (from_id = ANY($1::int[]) OR into_id = ANY($1::int[]))`, [p.all.map((x) => x.id)]);
    await q.query(`UPDATE customers SET merged_into = NULL WHERE merged_into = $1`, [customerId]);
    await del("customers", `DELETE FROM customers WHERE id = ANY($1::int[])`, [p.all.map((x) => x.id)]);
    const receipt = { deletedAt: new Date().toISOString(), deletedBy: staff.name, customer: customerId, deleted: counts, auditRowsBlanked: out.auditRows.length,
      kept: kept ? `${kept} one-way mark${kept === 1 ? "" : "s"} that an address asked not to be contacted. The address itself cannot be read back from it.` : "nothing" };
    // The receipt names no name, address or number: only counts and the ids of the audit rows that were blanked.
    await auditIn(q, staff.accountId, { kind: "person", userId: staff.userId }, "person_deleted", null, { customerId, deleted: counts, keptMarks: kept, auditRows: out.auditRows });
    return { ok: true, receipt };
  });
}
