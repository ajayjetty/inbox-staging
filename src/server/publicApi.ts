/**
 * The public API, version 1: for another program to read conversations, customers and articles, write articles,
 * file a customer's message from another system, add an internal note, and leave a drafted reply.
 *
 * What it cannot do, on purpose: send anything to a customer. A reply left through the API is a draft. It waits in
 * the desk for a person's yes like any other draft. There is no address here that calls the send door.
 *
 * Each key belongs to one account and carries that account's number, so every query runs behind the wall as that
 * account and no query here needs to look across accounts.
 */
import crypto from "node:crypto";
import type { Express, Request, Response } from "express";
import { withAccount, type Q } from "./db";
import { audit, auditIn } from "./audit";
import { addMessage, conversationFor, lastCustomerMessageId, noteContact } from "./conversations";
import { senderKey } from "./emailAddress";
import { isStopWord, recordOptOut } from "./optOuts";
import { phoneKey } from "./phone";
import { redact } from "./privacy";
import { makeLimiter } from "./rateLimit";
import { listArticles, saveArticle } from "./knowledge";
import { route as routeConversation } from "./routing";
import { applyReading, readMessage } from "./reader";
import { raiseAlert } from "./alerts";
import { makeDraft } from "./answerer";
import { emitLater } from "./events";
import type { Staff } from "./auth";

/**
 * What a key may do. `write` may do everything the API offers. `draft_only` may file messages, add notes and leave
 * drafted replies, and may write articles only as drafts: it cannot make an article live, change a live one, or take
 * one down. Live articles are what the website chat answers from, so a key that cannot touch them cannot put words in
 * the chat's mouth, even if it is stolen.
 */
export const SCOPES = ["read", "write", "draft_only"] as const;
export type Scope = (typeof SCOPES)[number];
type Key = { id: number; accountId: number; name: string; scopes: string[]; createdBy: number };

const hashKey = (key: string): string => crypto.createHash("sha256").update(key).digest("hex");
const KEY_RE = /^ibx_(\d{1,9})_([A-Za-z0-9_-]{43})$/;

/** Make a key. The key itself is returned once, here, and only its hash is kept. */
export async function createApiKey(staff: Staff, input: Record<string, unknown>): Promise<{ ok: boolean; why?: string; id?: number; key?: string }> {
  const name = String(input.name ?? "").trim().slice(0, 80);
  const days = input.expiresInDays == null || input.expiresInDays === "" ? null : Math.round(Number(input.expiresInDays));
  if (days != null && !(days >= 1 && days <= 3650)) return { ok: false, why: "A key can end in 1 to 3650 days, or leave it empty for a key with no end date." };
  const scopes = [...new Set((Array.isArray(input.scopes) ? input.scopes : ["read"]).map(String))].filter((s) => (SCOPES as readonly string[]).includes(s)).sort();
  if (!name) return { ok: false, why: "Give the key a name that says what uses it." };
  if (!scopes.length) return { ok: false, why: `Pick what the key may do: ${SCOPES.join(", ")}.` };
  const key = `ibx_${staff.accountId}_${crypto.randomBytes(32).toString("base64url")}`;
  const id = await withAccount(staff.accountId, async (q) => {
    const row = (await q.query<{ id: number }>(`INSERT INTO api_keys (account_id, name, key_hash, hint, scopes, created_by, expires_at) VALUES ($1,$2,$3,$4,$5,$6, CASE WHEN $7::int IS NULL THEN NULL ELSE now() + interval '1 day' * $7::int END) RETURNING id`, [staff.accountId, name, hashKey(key), key.slice(-4), scopes, staff.userId, days])).rows[0];
    await auditIn(q, staff.accountId, { kind: "person", userId: staff.userId }, "api_key_created", null, { keyId: row.id, name, scopes, expiresInDays: days });
    return row.id;
  });
  return { ok: true, id, key };
}
export async function listApiKeys(staff: Staff) {
  return (await withAccount(staff.accountId, (q) => q.query(`SELECT id, name, hint, scopes, created_at, last_used_at, revoked_at, expires_at, (expires_at IS NOT NULL AND expires_at <= now()) AS expired FROM api_keys ORDER BY id`))).rows;
}
export async function revokeApiKey(staff: Staff, id: number): Promise<{ ok: boolean; why?: string }> {
  return withAccount(staff.accountId, async (q) => {
    const row = (await q.query(`UPDATE api_keys SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL RETURNING id`, [id])).rows[0];
    if (!row) return { ok: false, why: "There is no such key, or it is already switched off." };
    await auditIn(q, staff.accountId, { kind: "person", userId: staff.userId }, "api_key_revoked", null, { keyId: id });
    return { ok: true };
  });
}

/** What one key wrote, newest first, from the audit trail: every write through the API carries the key's id. */
export async function apiKeyActivity(staff: Staff, id: number): Promise<{ ok: boolean; why?: string; name?: string; activity?: Array<{ at: string; action: string; conversationId: number | null; detail: Record<string, unknown> }> }> {
  return withAccount(staff.accountId, async (q) => {
    const key = (await q.query<{ name: string }>(`SELECT name FROM api_keys WHERE id = $1`, [id])).rows[0];
    if (!key) return { ok: false, why: "There is no such key." };
    const rows = (await q.query(`SELECT at, action, conversation_id, detail FROM audit WHERE detail->>'keyId' = $1 AND NOT erased ORDER BY id DESC LIMIT 200`, [String(id)])).rows;
    return { ok: true, name: key.name, activity: rows.map((r) => ({ at: new Date(r.at).toISOString(), action: r.action, conversationId: r.conversation_id, detail: r.detail })) };
  });
}

export class ApiError extends Error { constructor(public status: number, public code: string, message: string) { super(message); } }
const bad = (message: string) => new ApiError(400, "bad_request", message);
const missing = (what: string) => new ApiError(404, "not_found", `There is no such ${what}.`);

export const apiLimiters = { perKey: makeLimiter({ perKey: 300, windowMs: 60_000 }) };
// Someone trying keys is slowed: after 30 wrong ones from one address in ten minutes, nothing is looked up for a while.
const wrongKeys = new Map<string, number[]>();
const WRONG_MAX = 30, WRONG_WINDOW = 10 * 60_000;
export const resetWrongKeysForTests = (): void => wrongKeys.clear();

async function keyOf(req: Request): Promise<Key> {
  const ip = req.ip || req.socket?.remoteAddress || "unknown", now = Date.now();
  const recent = (wrongKeys.get(ip) ?? []).filter((t) => t > now - WRONG_WINDOW);
  if (recent.length >= WRONG_MAX) throw new ApiError(429, "too_many_requests", "Too many requests with a wrong key. Wait a few minutes.");
  const refuse = () => { recent.push(now); wrongKeys.set(ip, recent); if (wrongKeys.size > 20_000) wrongKeys.clear(); return new ApiError(401, "unauthorized", "Send a key in the Authorization header: Bearer <key>. This key is missing, wrong, switched off or past its end date."); };
  const given = /^Bearer\s+(\S+)$/i.exec(String(req.headers.authorization ?? ""))?.[1] ?? "";
  const m = KEY_RE.exec(given);
  if (!m) throw refuse();
  const accountId = Number(m[1]);
  const row = (await withAccount(accountId, (q) => q.query<{ id: number; name: string; scopes: string[]; created_by: number }>(
    `UPDATE api_keys SET last_used_at = now() WHERE key_hash = $1 AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > now()) RETURNING id, name, scopes, created_by`, [hashKey(given)]))).rows[0];
  if (!row) throw refuse();
  return { id: row.id, accountId, name: row.name, scopes: row.scopes, createdBy: row.created_by };
}

const int = (v: unknown, name: string, { min = 1, max = 2_000_000_000, fallback }: { min?: number; max?: number; fallback?: number } = {}): number => {
  if (v == null || v === "") { if (fallback != null) return fallback; throw bad(`${name} is needed.`); }
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw bad(`${name} must be a whole number from ${min} to ${max}.`);
  return n;
};
const page = (req: Request) => ({ after: int(req.query.after, "after", { min: 0, fallback: 0 }), limit: int(req.query.limit, "limit", { max: 100, fallback: 50 }) });
const listOf = <T extends { id: number }>(rows: T[], limit: number) => ({ data: rows.slice(0, limit), next_after: rows.length > limit ? rows[limit - 1].id : null });
const text = (v: unknown, name: string, max: number, needed = true): string => {
  if (v == null || v === "") { if (needed) throw bad(`${name} is needed.`); return ""; }
  if (typeof v !== "string") throw bad(`${name} must be text.`);
  if (v.length > max) throw bad(`${name} is longer than ${max} characters.`);
  return v.trim();
};
const iso = (d: unknown): string | null => (d == null ? null : new Date(d as string).toISOString());

const CONV = `c.id, c.channel, c.subject, c.status, c.priority, c.assigned_to, c.team_id, c.customer_id, c.created_at, c.last_message_at,
  COALESCE((SELECT array_agg(t.tag ORDER BY t.tag) FROM conversation_tags t WHERE t.conversation_id = c.id), '{}') AS tags`;
const conv = (r: any) => ({ id: r.id, channel: r.channel, subject: r.subject ?? null, status: r.status, priority: r.priority, assigned_to: r.assigned_to ?? null, team_id: r.team_id ?? null, customer_id: r.customer_id ?? null, tags: r.tags ?? [], created_at: iso(r.created_at), last_message_at: iso(r.last_message_at) });
const msg = (r: any) => ({ id: r.id, conversation_id: r.conversation_id, from: r.sender, body: r.body, created_at: iso(r.created_at), delivery: r.delivery ?? null });
const cust = (r: any) => ({ id: r.id, name: r.name ?? null, email: r.email ?? null, phone: r.phone ?? null, opted_out_email: r.opt_out_email, opted_out_text: r.opt_out_text, created_at: iso(r.created_at) });
const art = (r: any) => ({ id: r.id, title: r.title, body: r.body, state: r.state, version: r.version, updated_at: iso(r.updated_at) });
const messagesIn = async (q: Q, id: number, after: number, limit: number) => (await q.query(`SELECT id, conversation_id, sender, body, created_at, delivery FROM messages WHERE conversation_id = $1 AND id > $2 ORDER BY id LIMIT $3`, [id, after, limit])).rows;
const mustHaveConversation = async (q: Q, id: number) => { const c = (await q.query(`SELECT * FROM conversations WHERE id = $1`, [id])).rows[0]; if (!c) throw missing("conversation"); return c; };

type Ctx = { key: Key; req: Request };
export type ApiRoute = {
  method: "get" | "post" | "put"; path: string; scope: Scope; summary: string; description?: string;
  query?: string[]; body?: string; returns: string; status?: number;
  run(ctx: Ctx): Promise<unknown>;
};

/** Every address of the public API. The description file in docs/api is built from this list, and a test holds the two together. */
export const API_ROUTES: ApiRoute[] = [
  { method: "get", path: "/conversations", scope: "read", summary: "List conversations", description: "Oldest first by id. Merged-away and junk conversations are left out.", query: ["after", "limit", "status", "channel", "customer_id", "updated_since"], returns: "ConversationList",
    run: async ({ key, req }) => {
      const { after, limit } = page(req), where = ["c.id > $1", "c.merged_into IS NULL", "NOT c.junk"], params: unknown[] = [after];
      const add = (sql: string, v: unknown) => { params.push(v); where.push(sql.replace("?", `$${params.length}`)); };
      if (req.query.status) { if (!["open", "waiting_us", "waiting_customer", "solved", "closed"].includes(String(req.query.status))) throw bad("status is not one this desk uses."); add("c.status = ?", req.query.status); }
      if (req.query.channel) add("c.channel = ?", text(req.query.channel, "channel", 20));
      if (req.query.customer_id) add("c.customer_id = ?", int(req.query.customer_id, "customer_id"));
      if (req.query.updated_since) { const d = new Date(String(req.query.updated_since)); if (Number.isNaN(d.getTime())) throw bad("updated_since must be a date and time, for example 2027-09-01T00:00:00Z."); add("c.last_message_at >= ?", d); }
      params.push(limit + 1);
      const rows = (await withAccount(key.accountId, (q) => q.query(`SELECT ${CONV} FROM conversations c WHERE ${where.join(" AND ")} ORDER BY c.id LIMIT $${params.length}`, params))).rows;
      return listOf(rows.map(conv), limit);
    } },
  { method: "post", path: "/conversations", scope: "write", summary: "File a customer's message from another system", status: 201, body: "NewConversation", returns: "Filed",
    description: "Use this when a customer wrote to you somewhere else (a form, a marketplace, another tool) and the message should be answered from the desk. The message is filed as coming from the customer, a draft reply is made, and nothing is sent. Sending the same external_id again files nothing and returns the first result, so a retry is safe. A later message from the same email address or phone number joins the same conversation.",
    run: async ({ key, req }) => {
      const b = req.body ?? {}, c = b.customer ?? {};
      const channel = text(b.channel, "channel", 10);
      if (channel !== "email" && channel !== "text") throw bad('channel must be "email" or "text": it decides how a reply would reach the customer.');
      const externalId = text(b.external_id, "external_id", 200), written = text(b.message, "message", 20_000), message = redact(written).text, subject = redact(text(b.subject, "subject", 200, false)).text;
      const name = text(c.name, "customer.name", 120, false), email = text(c.email, "customer.email", 320, false).toLowerCase(), phone = text(c.phone, "customer.phone", 40, false);
      if (channel === "email" && !/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(email)) throw bad("customer.email is needed for the email channel.");
      const line = channel === "text" ? phoneKey(phone) : "";
      if (channel === "text" && !/^\+\d{8,15}$/.test(line)) throw bad("customer.phone is needed for the text channel, with its country code.");
      const out = await withAccount(key.accountId, async (q) => {
        const first = (await q.query<{ id: number }>(`INSERT INTO inbound_seen (account_id, provider_key) VALUES ($1,$2) ON CONFLICT DO NOTHING RETURNING id`, [key.accountId, `api:${externalId}`])).rows[0];
        if (!first) { const was = (await q.query<{ conversation_id: number }>(`SELECT conversation_id FROM inbound_seen WHERE provider_key = $1`, [`api:${externalId}`])).rows[0]; return { id: was.conversation_id, filed: false, started: false, messageId: null as number | null }; }
        const { conversation, started } = await conversationFor(q, key.accountId, channel, channel === "email" ? senderKey(email) : line);
        if (subject && !conversation.subject) await q.query(`UPDATE conversations SET subject = $2 WHERE id = $1`, [conversation.id, subject]);
        await noteContact(q, key.accountId, conversation.id, { name: name || null, email: email || null, phone: channel === "text" ? line : phone || null });
        const messageId = await addMessage(q, conversation, "customer", written, { note: `Filed through the API by the key "${key.name}".` });
        await q.query(`UPDATE inbound_seen SET conversation_id = $2 WHERE id = $1`, [first.id, conversation.id]);
        await auditIn(q, key.accountId, { kind: "customer" }, "message_in", conversation.id, { channel, via: "api", keyId: key.id });
        if (!conversation.junk) await raiseAlert(q, key.accountId, started ? "new_conversation" : "new_message", `${name || email || phone} (through the API): ${message.slice(0, 120)}`, conversation.id);
        return { id: conversation.id as number, filed: true, started, messageId };
      });
      if (out.filed) {
        // A request to stop counts however it reaches the desk: no draft, and nothing more goes to them.
        const reading = isStopWord(message) ? null : await readMessage(key.accountId, message, out.id, subject);
        if (!reading || (reading.read && reading.stop)) await withAccount(key.accountId, async (q) => {
          await recordOptOut(q, key.accountId, channel, channel === "email" ? email : line, out.id, message);
          await addMessage(q, { id: out.id, account_id: key.accountId }, "system", channel === "email" ? "This person asked not to be emailed. Nothing more will be sent to this address." : "This person asked not to be texted. Nothing more will be sent to this number.");
        });
        else {
          await applyReading(key.accountId, out.id, reading);
          await withAccount(key.accountId, (q) => routeConversation(q, key.accountId, out.id, out.messageId, reading.read ? reading.about : null));
          await makeDraft({ id: key.accountId, name: await accountName(key.accountId) }, out.id, reading).catch((e) => console.error("[api] draft:", (e as Error)?.message));
        }
        const from = name || email || phone;
        if (out.started) emitLater(key.accountId, "ticket.created", { ticket: out.id, channel, from });
        emitLater(key.accountId, "message.received", { ticket: out.id, channel, from, body: message.slice(0, 4000) });
      }
      return { conversation_id: out.id, filed: out.filed, sent_to_customer: false };
    } },
  { method: "get", path: "/conversations/:id", scope: "read", summary: "Read one conversation with its messages", description: "Up to the 200 most recent messages. Internal notes are not included.", returns: "ConversationWithMessages",
    run: async ({ key, req }) => withAccount(key.accountId, async (q) => {
      const id = int(req.params.id, "id");
      const c = (await q.query(`SELECT ${CONV} FROM conversations c WHERE c.id = $1`, [id])).rows[0];
      if (!c) throw missing("conversation");
      const rows = (await q.query(`SELECT * FROM (SELECT id, conversation_id, sender, body, created_at, delivery FROM messages WHERE conversation_id = $1 ORDER BY id DESC LIMIT 200) m ORDER BY id`, [id])).rows;
      return { ...conv(c), messages: rows.map(msg) };
    }) },
  { method: "get", path: "/conversations/:id/messages", scope: "read", summary: "List a conversation's messages", query: ["after", "limit"], returns: "MessageList",
    run: async ({ key, req }) => withAccount(key.accountId, async (q) => {
      const id = int(req.params.id, "id"), { after, limit } = page(req);
      await mustHaveConversation(q, id);
      return listOf((await messagesIn(q, id, after, limit + 1)).map(msg), limit);
    }) },
  { method: "post", path: "/conversations/:id/notes", scope: "write", summary: "Add an internal note", description: "A note is for staff. It is never sent and never shown to the customer.", status: 201, body: "NewNote", returns: "Note",
    run: async ({ key, req }) => withAccount(key.accountId, async (q) => {
      const id = int(req.params.id, "id"), body = redact(text(req.body?.body, "body", 5000)).text;
      await mustHaveConversation(q, id);
      const row = (await q.query(`INSERT INTO notes (account_id, conversation_id, user_id, author, body) VALUES ($1,$2,$3,$4,$5) RETURNING id, conversation_id, body, created_at`, [key.accountId, id, key.createdBy, `API key: ${key.name}`, body])).rows[0];
      await auditIn(q, key.accountId, { kind: "system" }, "note_added", id, { noteId: row.id, via: "api", keyId: key.id });
      return { id: row.id, conversation_id: row.conversation_id, body: row.body, created_at: iso(row.created_at) };
    }) },
  { method: "post", path: "/conversations/:id/drafts", scope: "write", summary: "Leave a drafted reply for a person to approve", status: 201, body: "NewDraft", returns: "Draft",
    description: "The draft waits in the desk. A person reads it, may change it, and presses Send, or discards it. This call sends nothing, and there is no call that does.",
    run: async ({ key, req }) => withAccount(key.accountId, async (q) => {
      const id = int(req.params.id, "id"), body = text(req.body?.body, "body", 10_000);
      await mustHaveConversation(q, id);
      await q.query(`UPDATE drafts SET status = 'superseded', settled_at = now() WHERE conversation_id = $1 AND status = 'waiting' AND made_by IN ('model','api')`, [id]);
      const row = (await q.query(`INSERT INTO drafts (account_id, conversation_id, in_reply_to, body, made_by) VALUES ($1,$2,$3,$4,'api') RETURNING id, conversation_id, body, status, created_at`, [key.accountId, id, await lastCustomerMessageId(q, id), body])).rows[0];
      await auditIn(q, key.accountId, { kind: "system" }, "draft_made", id, { draftId: row.id, by: "api", keyId: key.id });
      return { id: row.id, conversation_id: row.conversation_id, body: row.body, status: row.status, created_at: iso(row.created_at), sent_to_customer: false };
    }) },
  { method: "get", path: "/customers", scope: "read", summary: "List customers", query: ["after", "limit", "email", "phone"], returns: "CustomerList",
    run: async ({ key, req }) => {
      const { after, limit } = page(req), where = ["id > $1", "merged_into IS NULL"], params: unknown[] = [after];
      if (req.query.email) { params.push(text(req.query.email, "email", 320).toLowerCase()); where.push(`lower(email) = $${params.length}`); }
      if (req.query.phone) { const k = phoneKey(text(req.query.phone, "phone", 40)); if (!k) throw bad("phone could not be read. Give it with its country code."); params.push(k); where.push(`phone = $${params.length}`); }
      params.push(limit + 1);
      const rows = (await withAccount(key.accountId, (q) => q.query(`SELECT id, name, email, phone, opt_out_email, opt_out_text, created_at FROM customers WHERE ${where.join(" AND ")} ORDER BY id LIMIT $${params.length}`, params))).rows;
      return listOf(rows.map(cust), limit);
    } },
  { method: "get", path: "/customers/:id", scope: "read", summary: "Read one customer", returns: "Customer",
    run: async ({ key, req }) => {
      const r = (await withAccount(key.accountId, (q) => q.query(`SELECT id, name, email, phone, opt_out_email, opt_out_text, created_at FROM customers WHERE id = $1`, [int(req.params.id, "id")]))).rows[0];
      if (!r) throw missing("customer");
      return cust(r);
    } },
  { method: "get", path: "/articles", scope: "read", summary: "List knowledge articles", query: ["state"], returns: "ArticleList", description: "All of them in one answer, drafts included. Only live articles are used to answer customers.",
    run: async ({ key, req }) => {
      const state = req.query.state ? String(req.query.state) : null;
      if (state && state !== "live" && state !== "draft") throw bad('state must be "live" or "draft".');
      return { data: (await listArticles(key.accountId)).filter((a: any) => !state || a.state === state).map(art), next_after: null };
    } },
  { method: "post", path: "/articles", scope: "write", summary: "Create an article", status: 201, body: "ArticleInput", returns: "Article",
    run: async ({ key, req }) => saveAndRead(key, undefined, req) },
  { method: "get", path: "/articles/:id", scope: "read", summary: "Read one article", returns: "Article",
    run: async ({ key, req }) => { const id = int(req.params.id, "id"); const a = (await listArticles(key.accountId)).find((x: any) => x.id === id); if (!a) throw missing("article"); return art(a); } },
  { method: "put", path: "/articles/:id", scope: "write", summary: "Replace an article", description: "The version before is kept and can be restored in the desk.", body: "ArticleInput", returns: "Article",
    run: async ({ key, req }) => { const id = int(req.params.id, "id"); if (!(await listArticles(key.accountId)).some((x: any) => x.id === id)) throw missing("article"); return saveAndRead(key, id, req); } },
];

const accountName = async (accountId: number): Promise<string> => (await import("./inbound")).accountById(accountId).then((a) => a?.name ?? "");
async function saveAndRead(key: Key, id: number | undefined, req: Request) {
  const draftOnly = !key.scopes.includes("write");
  const title = text(req.body?.title, "title", 200), body = text(req.body?.body, "body", 200_000), state = req.body?.state ?? (draftOnly ? "draft" : "live");
  if (state !== "live" && state !== "draft") throw bad('state must be "live" or "draft".');
  if (draftOnly) {
    // A key that may write only drafts cannot change what customers are told: not by making an article live, and not
    // by editing or taking down one that already is.
    if (state === "live") throw new ApiError(403, "forbidden", "This key may write articles only as drafts. A person makes an article live in the desk.");
    if (id && (await listArticles(key.accountId)).find((x: any) => x.id === id)?.state === "live") throw new ApiError(403, "forbidden", "This key may not change an article that is live. A person edits it in the desk.");
  }
  const saved = await saveArticle(key.accountId, { id, title, body, state, source: id ? undefined : "api" }, `API key: ${key.name}`);
  await audit(key.accountId, { kind: "system" }, "article_saved", null, { articleId: saved, via: "api", keyId: key.id });
  return art((await listArticles(key.accountId)).find((x: any) => x.id === saved));
}

export const API_BASE = "/api/v1";
export function registerPublicApi(app: Express): void {
  for (const r of API_ROUTES) {
    app[r.method](`${API_BASE}${r.path}`, async (req: Request, res: Response) => {
      const fail = (e: ApiError) => res.status(e.status).json({ error: { code: e.code, message: e.message } });
      try {
        const key = await keyOf(req);
        const may = r.scope === "read" ? key.scopes.includes("read") : key.scopes.includes("write") || key.scopes.includes("draft_only");
        if (!may) return fail(new ApiError(403, "forbidden", `This key may not ${r.scope}. Make a key that may.`));
        if (!apiLimiters.perKey.allow(String(key.id), key.accountId)) return fail(new ApiError(429, "too_many_requests", "Too many requests. This key may make 300 a minute."));
        res.status(r.status ?? 200).json(await r.run({ key, req }));
      } catch (e) {
        if (e instanceof ApiError) return fail(e);
        console.error("[api]", (e as Error)?.message);
        fail(new ApiError(500, "server_error", "Something went wrong."));
      }
    });
  }
}
