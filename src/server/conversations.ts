/**
 * Customer conversations: one thread per person per channel (web chat, email, text), all in one list.
 * Carried over from the parent engine's customer conversations file, rewritten onto plain SQL behind the account wall.
 */
import { withAccount, type Q, type Row } from "./db";
import { phoneKey } from "./phone";
import { redact } from "./privacy";
import { detectLanguage } from "./language";

export type Sender = "customer" | "ai" | "person" | "system";
/** "web", "email" and "text" are built in. A channel plug-in adds its own name. */
export type Channel = string;

/** A key a public page may name a visitor by: URL-safe, 8 to 64 characters. */
export function isVisitorKey(k: unknown): k is string {
  // Keys that start with idv_ belong to visitors whose identity was checked. A browser may not pick one.
  // Long enough and varied enough not to be guessed: 16 to 64 characters, at least six different ones.
  return typeof k === "string" && /^[A-Za-z0-9_-]{16,64}$/.test(k) && new Set(k).size >= 6 && !k.startsWith("idv_");
}

export function whoOf(c: { visitor_name?: string | null; visitor_email?: string | null; visitor_phone?: string | null }): string {
  return c.visitor_name || c.visitor_email || c.visitor_phone || "A visitor";
}

/** Find the conversation, or start it. Two messages at the same moment start one conversation, not two. */
export async function conversationFor(q: Q, accountId: number, channel: Channel, visitorKey: string): Promise<{ conversation: Row; started: boolean }> {
  const made = await q.query(`INSERT INTO conversations (account_id, channel, visitor_key) VALUES ($1,$2,$3)
    ON CONFLICT (account_id, channel, visitor_key) DO NOTHING RETURNING *`, [accountId, channel, visitorKey]);
  if (made.rows[0]) return { conversation: made.rows[0], started: true };
  const found = await q.query(`SELECT * FROM conversations WHERE channel = $1 AND visitor_key = $2`, [channel, visitorKey]);
  return { conversation: found.rows[0], started: false };
}

export async function addMessage(q: Q, c: Row, sender: Sender, body: string,
  src: { articleId?: number | null; passage?: string | null; note?: string | null } = {}): Promise<number | null> {
  // Card numbers, bank account numbers and ID numbers are taken out before the message is stored, whoever wrote it.
  const cleaned = redact(String(body ?? "").trim());
  const text = cleaned.text;
  if (!text) return null;
  if (cleaned.removed.length) src = { ...src, note: [src.note, `Removed before storing: ${[...new Set(cleaned.removed)].map((k) => ({ card: "a card number", bank: "a bank account number", id: "an ID number", code: "a card security code" })[k]).join(", ")}.`].filter(Boolean).join(" ") };
  const row = (await q.query<{ id: number }>(
    `INSERT INTO messages (account_id, conversation_id, sender, body, source_article_id, source_passage, note) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
    [c.account_id, c.id, sender, text, src.articleId ?? null, src.passage ?? null, src.note ?? null])).rows[0];
  // Which language the customer is writing in, when it can be told. The latest sure guess stands.
  if (sender === "customer") { const lang = detectLanguage(text); if (lang) { await q.query(`UPDATE conversations SET language = $2 WHERE id = $1`, [c.id, lang]); c.language = lang; } }
  // A customer writing again brings a ticket back to us, whatever state it was in (reopen on reply). It also wakes a
  // snoozed ticket, and makes a merged-away ticket its own ticket again so the new message is not hidden.
  await q.query(`UPDATE conversations SET last_message_at = now()${sender === "customer" ? ", snoozed_until = NULL, merged_into = NULL, solved_at = NULL, status = CASE WHEN status = 'open' THEN 'open' ELSE 'waiting_us' END" : ""} WHERE id = $1`, [c.id]);
  return row?.id ?? null;
}

/** Tie a conversation to a customer row, by email or phone. One person, one row per account. */
export async function noteContact(q: Q, accountId: number, conversationId: number, c: { name?: string | null; email?: string | null; phone?: string | null }): Promise<number | null> {
  const email = c.email?.trim().toLowerCase() || null;
  const phone = phoneKey(c.phone) || null;
  const name = c.name?.trim().slice(0, 255) || null;
  let customerId: number | null = null;
  if (email) {
    customerId = (await q.query<{ id: number }>(`INSERT INTO customers (account_id, name, email) VALUES ($1,$2,$3)
      ON CONFLICT (account_id, lower(email)) WHERE email IS NOT NULL DO UPDATE SET name = coalesce(customers.name, excluded.name) RETURNING id`, [accountId, name, email])).rows[0].id;
  } else if (phone) {
    customerId = (await q.query<{ id: number }>(`INSERT INTO customers (account_id, name, phone) VALUES ($1,$2,$3)
      ON CONFLICT (account_id, phone) WHERE phone IS NOT NULL DO UPDATE SET name = coalesce(customers.name, excluded.name) RETURNING id`, [accountId, name, phone])).rows[0].id;
  }
  if (customerId != null) {
    // A merged customer row stays (so its opt-outs still count) and points at the person it was merged into.
    const into = (await q.query<{ merged_into: number | null }>(`SELECT merged_into FROM customers WHERE id = $1`, [customerId])).rows[0]?.merged_into;
    if (into) customerId = into;
  }
  await q.query(`UPDATE conversations SET visitor_name = coalesce($2, visitor_name), visitor_email = coalesce($3, visitor_email),
    visitor_phone = coalesce($4, visitor_phone), customer_id = coalesce($5, customer_id) WHERE id = $1`, [conversationId, name, email, phone, customerId]);
  return customerId;
}

export type ChatRow = { id: number; channel: string; who: string; status: string; last: string; lastFrom: string; at: string; unread: boolean; needsPerson: boolean; takenOver: boolean; waitingDraft: boolean };

export async function listFor(accountId: number, limit = 100): Promise<ChatRow[]> {
  const rows = (await withAccount(accountId, (q) => q.query(`
    SELECT c.*, m.body AS last_body, m.sender AS last_sender,
      EXISTS (SELECT 1 FROM drafts d WHERE d.conversation_id = c.id AND d.status = 'waiting') AS waiting_draft
    FROM conversations c
    LEFT JOIN LATERAL (SELECT body, sender FROM messages WHERE conversation_id = c.id ORDER BY id DESC LIMIT 1) m ON true
    ORDER BY c.last_message_at DESC, c.id DESC LIMIT $1`, [limit]))).rows;
  return rows.map((c) => ({
    id: c.id, channel: c.channel, who: whoOf(c), status: c.status, last: c.last_body ?? "", lastFrom: c.last_sender ?? "",
    at: new Date(c.last_message_at).toISOString(),
    unread: c.last_sender === "customer" && (!c.seen_at || new Date(c.last_message_at).getTime() > new Date(c.seen_at).getTime()),
    needsPerson: !!c.needs_person, takenOver: c.taken_over_by != null, waitingDraft: !!c.waiting_draft,
  }));
}

export async function conversationById(q: Q, id: number): Promise<Row | null> {
  return (await q.query(`SELECT * FROM conversations WHERE id = $1`, [id])).rows[0] ?? null;
}

export async function messagesOf(q: Q, conversationId: number, afterId = 0): Promise<Row[]> {
  return (await q.query(`SELECT m.id, m.sender, m.body, m.source_article_id, m.source_passage, m.note, m.created_at, m.full_body, m.html_safe, m.cc, m.delivery, m.delivery_note, m.media,
    (SELECT coalesce(json_agg(json_build_object('id', a.id, 'filename', a.filename, 'mime', a.mime, 'size', a.size) ORDER BY a.id), '[]'::json) FROM attachments a WHERE a.message_id = m.id) AS files
    FROM messages m WHERE m.conversation_id = $1 AND m.id > $2 ORDER BY m.id`, [conversationId, afterId])).rows;
}

/** The last customer message in a conversation: what a reply answers. */
export async function lastCustomerMessageId(q: Q, conversationId: number): Promise<number | null> {
  return (await q.query<{ id: number }>(`SELECT id FROM messages WHERE conversation_id = $1 AND sender = 'customer' ORDER BY id DESC LIMIT 1`, [conversationId])).rows[0]?.id ?? null;
}

/** The tail of a conversation, shaped for a model. Older messages are counted, not sent. */
export function promptTail(rows: Array<{ sender: string; body: string }>, n = 10): Array<{ role: "user" | "assistant"; content: string }> {
  const tail = rows.filter((r) => r.sender !== "system").slice(-n).map((r) => (r.sender === "customer"
    ? { role: "user" as const, content: r.body }
    : { role: "assistant" as const, content: r.sender === "person" ? `(A person on the team replied:) ${r.body}` : r.body }));
  const older = rows.length - tail.length;
  if (older > 0 && tail.length) tail[0] = { ...tail[0], content: `[Earlier in this conversation: ${older} message${older === 1 ? "" : "s"} before these, not shown here.]\n${tail[0].content}` };
  return tail;
}
