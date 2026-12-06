/**
 * The working desk: ticket status with rules, assignment, priority and due date, tags, internal notes, saved replies
 * and search. Internal notes live in their own table, so a note cannot reach a customer: the send door sends drafts,
 * the website chat reads messages, and neither reads notes.
 */
import { withAccount, sys, type Row } from "./db";
import { auditIn } from "./audit";
import { whoOf } from "./conversations";
import { redact } from "./privacy";
import type { Staff } from "./auth";

export const STATUSES = ["open", "waiting_us", "waiting_customer", "solved", "closed"] as const;
export type Status = (typeof STATUSES)[number];
const STATUS_LABEL: Record<Status, string> = { open: "Open", waiting_us: "Waiting on us", waiting_customer: "Waiting on customer", solved: "Solved", closed: "Closed" };
export const PRIORITIES = ["low", "normal", "high", "urgent"] as const;
type Priority = (typeof PRIORITIES)[number];

/**
 * The moves a person may make by hand. A closed ticket can only be reopened. Everything else may move to any other
 * state. (A customer writing again moves a ticket to "waiting on us" by itself; a sent reply moves it to "waiting on customer".)
 */
export function canMove(from: Status, to: Status): boolean {
  if (from === to) return false;
  if (from === "closed") return to === "open";
  return true;
}

const person = (s: Staff) => ({ kind: "person" as const, userId: s.userId });

export async function setStatus(staff: Staff, conversationId: number, to: string): Promise<{ ok: boolean; why?: string }> {
  if (!(STATUSES as readonly string[]).includes(to)) return { ok: false, why: "Unknown status." };
  return withAccount(staff.accountId, async (q) => {
    const c = (await q.query<{ status: Status }>(`SELECT status FROM conversations WHERE id = $1`, [conversationId])).rows[0];
    if (!c) return { ok: false, why: "There is no such conversation." };
    if (!canMove(c.status, to as Status)) return { ok: false, why: c.status === to ? "It is already in that state." : "A closed ticket can only be reopened." };
    await q.query(`UPDATE conversations SET status = $2, solved_at = CASE WHEN $2 IN ('solved','closed') THEN coalesce(solved_at, now()) ELSE NULL END WHERE id = $1`, [conversationId, to]);
    await auditIn(q, staff.accountId, person(staff), "status_changed", conversationId, { from: c.status, to });
    if (to === "solved") {
      const { prepareQuestion } = await import("./satisfaction");
      const draftId = await prepareQuestion(q, staff.accountId, staff.accountName, conversationId);
      if (draftId) await auditIn(q, staff.accountId, { kind: "system" }, "draft_made", conversationId, { draftId, by: "system", what: "satisfaction question" });
    }
    return { ok: true };
  });
}

/** The people on this account. Read before the wall, because the app role cannot read the sign-in table. */
export async function teamOf(accountId: number): Promise<Array<{ id: number; name: string; active: boolean }>> {
  return (await sys((q) => q.query<{ id: number; name: string; active: boolean }>(`SELECT id, name, active FROM users WHERE account_id = $1 ORDER BY id`, [accountId]))).rows;
}

export async function assign(staff: Staff, conversationId: number, userId: number | null): Promise<{ ok: boolean; why?: string }> {
  // Only a person on the same account can be given a ticket.
  const who = userId == null ? null : (await teamOf(staff.accountId)).find((u) => u.id === userId);
  if (userId != null && !who) return { ok: false, why: "That person is not on this account." };
  if (who && !who.active) return { ok: false, why: `${who.name} has been switched off, so they cannot be given tickets.` };
  return withAccount(staff.accountId, async (q) => {
    const was = (await q.query<{ assigned_to: number | null }>(`SELECT assigned_to FROM conversations WHERE id = $1 FOR UPDATE`, [conversationId])).rows[0];
    if (!was) return { ok: false, why: "There is no such conversation." };
    await q.query(`UPDATE conversations SET assigned_to = $2 WHERE id = $1`, [conversationId, userId]);
    await auditIn(q, staff.accountId, person(staff), "assigned", conversationId, { from: was.assigned_to, to: userId });
    return { ok: true };
  });
}

export async function setPriority(staff: Staff, conversationId: number, priority: string, dueAt: string | null | undefined): Promise<{ ok: boolean; why?: string }> {
  if (!(PRIORITIES as readonly string[]).includes(priority)) return { ok: false, why: "Unknown priority." };
  let due: Date | null = null;
  if (dueAt) { due = new Date(dueAt); if (Number.isNaN(due.getTime())) return { ok: false, why: "That due date could not be read." }; }
  return withAccount(staff.accountId, async (q) => {
    const was = (await q.query<{ priority: string; due_at: Date | null }>(`SELECT priority, due_at FROM conversations WHERE id = $1 FOR UPDATE`, [conversationId])).rows[0];
    if (!was) return { ok: false, why: "There is no such conversation." };
    await q.query(`UPDATE conversations SET priority = $2, due_at = $3 WHERE id = $1`, [conversationId, priority, due]);
    await auditIn(q, staff.accountId, person(staff), "priority_set", conversationId, { from: was.priority, priority, dueFrom: was.due_at ? new Date(was.due_at).toISOString() : null, dueAt: due?.toISOString() ?? null });
    return { ok: true };
  });
}

export function cleanTag(raw: unknown): string {
  // Letters of any language: a tag in German, Japanese or Arabic keeps its letters.
  return String(raw ?? "").normalize("NFC").toLowerCase().replace(/[^\p{L}\p{M}\p{N} _-]+/gu, "").trim().replace(/\s+/g, "-").slice(0, 40);
}

export async function tag(staff: Staff, conversationId: number, raw: unknown, add: boolean): Promise<{ ok: boolean; why?: string; tags?: string[] }> {
  const t = cleanTag(raw);
  if (!t) return { ok: false, why: "A tag needs letters or numbers." };
  return withAccount(staff.accountId, async (q) => {
    if (!(await q.query(`SELECT 1 FROM conversations WHERE id = $1`, [conversationId])).rows.length) return { ok: false, why: "There is no such conversation." };
    if (add) await q.query(`INSERT INTO conversation_tags (account_id, conversation_id, tag) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`, [staff.accountId, conversationId, t]);
    else await q.query(`DELETE FROM conversation_tags WHERE conversation_id = $1 AND tag = $2`, [conversationId, t]);
    await auditIn(q, staff.accountId, person(staff), add ? "tag_added" : "tag_removed", conversationId, { tag: t });
    return { ok: true, tags: (await q.query<{ tag: string }>(`SELECT tag FROM conversation_tags WHERE conversation_id = $1 ORDER BY tag`, [conversationId])).rows.map((r) => r.tag) };
  });
}

/** An internal note. Seen by the team only. It is not a message and not a draft, so nothing can send it. */
export async function addNote(staff: Staff, conversationId: number, body: string): Promise<{ ok: boolean; why?: string; id?: number }> {
  const text = redact(String(body ?? "").trim().slice(0, 5000)).text;
  if (!text) return { ok: false, why: "The note is empty." };
  return withAccount(staff.accountId, async (q) => {
    if (!(await q.query(`SELECT 1 FROM conversations WHERE id = $1`, [conversationId])).rows.length) return { ok: false, why: "There is no such conversation." };
    const id = (await q.query<{ id: number }>(`INSERT INTO notes (account_id, conversation_id, user_id, author, body) VALUES ($1,$2,$3,$4,$5) RETURNING id`, [staff.accountId, conversationId, staff.userId, staff.name, text])).rows[0].id;
    await auditIn(q, staff.accountId, person(staff), "note_added", conversationId, { noteId: id });
    return { ok: true, id };
  });
}

export async function ticketExtras(staff: Staff, conversationId: number) {
  return withAccount(staff.accountId, async (q) => ({
    tags: (await q.query<{ tag: string }>(`SELECT tag FROM conversation_tags WHERE conversation_id = $1 ORDER BY tag`, [conversationId])).rows.map((r) => r.tag),
    notes: (await q.query(`SELECT id, author, body, created_at FROM notes WHERE conversation_id = $1 ORDER BY id`, [conversationId])).rows,
  }));
}

/** Saved replies with fill-in fields. A field with no value is left visible so a person sees it before sending. */
export const FIELDS = ["customer_name", "first_name", "ticket_number", "agent_name", "business_name"] as const;
export function fillFields(body: string, values: Partial<Record<(typeof FIELDS)[number] | `field_${string}`, string | null | undefined>>): { text: string; missing: string[] } {
  const missing = new Set<string>();
  const text = body.replace(/\{\{\s*([a-z0-9_]+)\s*\}\}/g, (whole, name: string) => {
    const v = (values as Record<string, string | null | undefined>)[name];
    if (typeof v === "string" && v.trim()) return v.trim();
    missing.add(name);
    return whole;
  });
  return { text, missing: [...missing] };
}

export async function listSavedReplies(staff: Staff) {
  return (await withAccount(staff.accountId, (q) => q.query(`SELECT id, title, body FROM saved_replies ORDER BY title`))).rows;
}
export async function saveSavedReply(staff: Staff, title: string, body: string): Promise<{ ok: boolean; why?: string; id?: number }> {
  const t = String(title ?? "").trim().slice(0, 120), b = String(body ?? "").trim().slice(0, 5000);
  if (!t || !b) return { ok: false, why: "A saved reply needs a title and a body." };
  const { listFields } = await import("./fields");
  const custom = new Set((await listFields(staff)).map((f) => `field_${f.key}`));
  const unknown = [...b.matchAll(/\{\{\s*([a-z0-9_]+)\s*\}\}/g)].map((m) => m[1]).filter((n) => !(FIELDS as readonly string[]).includes(n) && !custom.has(n));
  if (unknown.length) return { ok: false, why: `Unknown field: ${unknown[0]}. Fields are: ${FIELDS.join(", ")}.` };
  const id = (await withAccount(staff.accountId, (q) => q.query<{ id: number }>(`INSERT INTO saved_replies (account_id, title, body) VALUES ($1,$2,$3)
    ON CONFLICT (account_id, title) DO UPDATE SET body = excluded.body RETURNING id`, [staff.accountId, t, b]))).rows[0].id;
  return { ok: true, id };
}
/** The saved reply with this conversation's values filled in. It is returned as text for the reply box; it is not sent. */
export async function fillSavedReply(staff: Staff, replyId: number, conversationId: number): Promise<{ ok: boolean; why?: string; text?: string; missing?: string[] }> {
  return withAccount(staff.accountId, async (q) => {
    const r = (await q.query<{ body: string }>(`SELECT body FROM saved_replies WHERE id = $1`, [replyId])).rows[0];
    const c = (await q.query(`SELECT c.id, c.visitor_name, (SELECT fields FROM customers k WHERE k.id = c.customer_id) AS fields FROM conversations c WHERE c.id = $1`, [conversationId])).rows[0];
    if (!r || !c) return { ok: false, why: "That saved reply or conversation does not exist." };
    const name = (c.visitor_name as string | null) ?? null;
    const custom = Object.fromEntries(Object.entries((c.fields ?? {}) as Record<string, unknown>).map(([k, v]) => [`field_${k}`, String(v)]));
    return { ok: true, ...fillFields(r.body, { customer_name: name, first_name: name?.split(" ")[0], ticket_number: String(c.id), agent_name: staff.name, business_name: staff.accountName, ...custom }) };
  });
}

export type Filter = { view?: "all" | "mine" | "unassigned" | "junk" | "snoozed"; status?: string; tag?: string; q?: string; priority?: string; team?: string };

/** The conversation list with filters and search. Search looks in message words, customer name, email, phone and subject. */
export async function searchConversations(staff: Staff, f: Filter = {}, limit = 100, now = new Date()) {
  const rows = await searchRows(staff, f, limit, now);
  const { targetsForMany } = await import("./targets");
  const targets = await targetsForMany(staff.accountId, rows.map((r) => r.id), now);
  return rows.map((r) => ({ ...r, targets: targets.get(r.id) ?? null }));
}

async function searchRows(staff: Staff, f: Filter, limit: number, now: Date) {
  const where: string[] = [`c.merged_into IS NULL`], params: unknown[] = [];
  const p = (v: unknown) => { params.push(v); return `$${params.length}`; };
  // Junk and snoozed tickets stay out of the working list. A snooze ends by itself when its time passes.
  where.push(f.view === "junk" ? `c.junk` : `NOT c.junk`);
  if (f.view === "snoozed") where.push(`c.snoozed_until > ${p(now)}`);
  else if (f.view !== "junk") where.push(`(c.snoozed_until IS NULL OR c.snoozed_until <= ${p(now)})`);
  if (f.view === "mine") where.push(`c.assigned_to = ${p(staff.userId)}`);
  if (f.view === "unassigned") where.push(`c.assigned_to IS NULL`);
  if (f.status && (STATUSES as readonly string[]).includes(f.status)) where.push(`c.status = ${p(f.status)}`);
  else if (f.status === "active") where.push(`c.status NOT IN ('solved','closed')`);
  if (f.team === "none") where.push(`c.team_id IS NULL`);
  else if (f.team && Number(f.team) > 0) where.push(`c.team_id = ${p(Number(f.team))}`);
  if (f.priority && (PRIORITIES as readonly string[]).includes(f.priority)) where.push(`c.priority = ${p(f.priority)}`);
  if (f.tag && cleanTag(f.tag)) where.push(`EXISTS (SELECT 1 FROM conversation_tags t WHERE t.conversation_id = c.id AND t.tag = ${p(cleanTag(f.tag))})`);
  const words = String(f.q ?? "").trim().slice(0, 200);
  if (words) {
    // Every word must appear somewhere: in a message, or in who the customer is.
    for (const w of words.split(/\s+/).slice(0, 8)) {
      const like = p(`%${w.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`);
      where.push(`(c.visitor_name ILIKE ${like} OR c.visitor_email ILIKE ${like} OR c.visitor_phone ILIKE ${like} OR c.subject ILIKE ${like}
        OR EXISTS (SELECT 1 FROM messages mm WHERE mm.conversation_id = c.id AND mm.body ILIKE ${like}))`);
    }
  }
  const rows = (await withAccount(staff.accountId, (q) => q.query(`
    SELECT c.*, m.body AS last_body, m.sender AS last_sender,
      EXISTS (SELECT 1 FROM drafts d WHERE d.conversation_id = c.id AND d.status = 'waiting') AS waiting_draft,
      ARRAY(SELECT tag FROM conversation_tags t WHERE t.conversation_id = c.id ORDER BY tag) AS tags
    FROM conversations c
    LEFT JOIN LATERAL (SELECT body, sender FROM messages WHERE conversation_id = c.id ORDER BY id DESC LIMIT 1) m ON true
    ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
    ORDER BY c.last_message_at DESC, c.id DESC LIMIT ${p(limit)}`, params))).rows as Row[];
  return rows.map((c) => ({
    id: c.id as number, channel: c.channel as string, who: whoOf(c), status: c.status as Status, last: (c.last_body ?? "") as string, lastFrom: (c.last_sender ?? "") as string,
    at: new Date(c.last_message_at).toISOString(),
    unread: c.last_sender === "customer" && (!c.seen_at || new Date(c.last_message_at).getTime() > new Date(c.seen_at).getTime()),
    needsPerson: !!c.needs_person, takenOver: c.taken_over_by != null, waitingDraft: !!c.waiting_draft,
    junk: !!c.junk, snoozedUntil: c.snoozed_until && new Date(c.snoozed_until).getTime() > now.getTime() ? new Date(c.snoozed_until).toISOString() : null,
    csat: (c.csat ?? null) as number | null, hasSuggestion: c.suggestion != null,
    assignedTo: (c.assigned_to ?? null) as number | null, teamId: (c.team_id ?? null) as number | null, priority: c.priority as Priority, dueAt: c.due_at ? new Date(c.due_at).toISOString() : null, tags: (c.tags ?? []) as string[],
  }));
}
