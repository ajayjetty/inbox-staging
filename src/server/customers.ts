/**
 * The customer page (every conversation with one person, across channels) and merging.
 *
 * Merging never deletes anything. A merged customer row stays and points at the person it was merged into, so an
 * opt-out recorded against its email or phone still blocks sends. A merged ticket keeps its row and is closed. Every
 * merge writes down exactly what it moved, so undo puts each thing back.
 */
import { withAccount, type Q } from "./db";
import { auditIn } from "./audit";
import { whoOf } from "./conversations";
import type { Staff } from "./auth";

const person = (s: Staff) => ({ kind: "person" as const, userId: s.userId });

export async function listCustomers(staff: Staff) {
  return (await withAccount(staff.accountId, (q) => q.query(`
    SELECT c.id, c.name, c.email, c.phone, c.opt_out_email, c.opt_out_text,
      (SELECT count(*)::int FROM conversations v WHERE v.customer_id = c.id AND v.merged_into IS NULL) AS conversations
    FROM customers c WHERE c.merged_into IS NULL ORDER BY c.id`))).rows;
}

export async function customerPage(staff: Staff, customerId: number) {
  return withAccount(staff.accountId, async (q) => {
    const c = (await q.query(`SELECT id, name, email, phone, opt_out_email, opt_out_text, merged_into, created_at, fields, timezone FROM customers WHERE id = $1`, [customerId])).rows[0];
    if (!c) return null;
    // The other addresses this person is known by: rows merged into this one.
    const also = (await q.query(`SELECT id, name, email, phone, opt_out_email, opt_out_text FROM customers WHERE merged_into = $1 ORDER BY id`, [customerId])).rows;
    const conversations = (await q.query(`
      SELECT v.id, v.channel, v.status, v.subject, v.last_message_at, v.visitor_name, v.visitor_email, v.visitor_phone,
        (SELECT body FROM messages m WHERE m.conversation_id = v.id ORDER BY m.id DESC LIMIT 1) AS last,
        (SELECT count(*)::int FROM messages m WHERE m.conversation_id = v.id) AS messages
      FROM conversations v WHERE v.customer_id = $1 AND v.merged_into IS NULL ORDER BY v.last_message_at DESC`, [customerId])).rows;
    return {
      customer: c, also,
      conversations: conversations.map((v) => ({ id: v.id, channel: v.channel, status: v.status, subject: v.subject, at: new Date(v.last_message_at).toISOString(), who: whoOf(v), last: v.last ?? "", messages: v.messages })),
      // If any address of this person is opted out on a channel, the page says so.
      optOuts: { email: [c, ...also].filter((r) => r.opt_out_email && r.email).map((r) => r.email as string), text: [c, ...also].filter((r) => r.opt_out_text && r.phone).map((r) => r.phone as string) },
    };
  });
}

type Result = { ok: boolean; why?: string; mergeId?: number };

/** Merge customer `fromId` into `intoId`: its conversations move to the kept person. Its row stays, pointing at the kept one. */
export async function mergeCustomers(staff: Staff, fromId: number, intoId: number): Promise<Result> {
  if (fromId === intoId) return { ok: false, why: "Pick two different customers." };
  return withAccount(staff.accountId, async (q) => {
    const rows = (await q.query(`SELECT id, name, merged_into FROM customers WHERE id IN ($1,$2)`, [fromId, intoId])).rows;
    const from = rows.find((r) => r.id === fromId), into = rows.find((r) => r.id === intoId);
    if (!from || !into) return { ok: false, why: "One of those customers does not exist." };
    if (from.merged_into || into.merged_into) return { ok: false, why: "One of those customers is already merged into another." };
    const moved = (await q.query<{ id: number }>(`UPDATE conversations SET customer_id = $2 WHERE customer_id = $1 RETURNING id`, [fromId, intoId])).rows.map((r) => r.id);
    // Rows merged into `from` earlier now follow it to the kept person.
    const followers = (await q.query<{ id: number }>(`UPDATE customers SET merged_into = $2 WHERE merged_into = $1 RETURNING id`, [fromId, intoId])).rows.map((r) => r.id);
    await q.query(`UPDATE customers SET merged_into = $2 WHERE id = $1`, [fromId, intoId]);
    const nameSet = !into.name && from.name;
    if (nameSet) await q.query(`UPDATE customers SET name = $2 WHERE id = $1`, [intoId, from.name]);
    const mergeId = (await q.query<{ id: number }>(`INSERT INTO merges (account_id, kind, from_id, into_id, detail, user_id) VALUES ($1,'customer',$2,$3,$4,$5) RETURNING id`,
      [staff.accountId, fromId, intoId, JSON.stringify({ conversations: moved, followers, nameSet: !!nameSet }), staff.userId])).rows[0].id;
    await auditIn(q, staff.accountId, person(staff), "customers_merged", null, { from: fromId, into: intoId, mergeId, conversations: moved.length });
    return { ok: true, mergeId };
  });
}

/** Merge ticket `fromId` into `intoId`: its messages, notes and tags move, its waiting drafts are set aside, and it is closed. */
export async function mergeTickets(staff: Staff, fromId: number, intoId: number): Promise<Result> {
  if (fromId === intoId) return { ok: false, why: "Pick two different tickets." };
  return withAccount(staff.accountId, async (q) => {
    const rows = (await q.query(`SELECT id, status, solved_at, channel, merged_into, visitor_name, visitor_email, visitor_phone FROM conversations WHERE id IN ($1,$2)`, [fromId, intoId])).rows;
    const from = rows.find((r) => r.id === fromId), into = rows.find((r) => r.id === intoId);
    if (!from || !into) return { ok: false, why: "One of those tickets does not exist." };
    if (from.merged_into || into.merged_into) return { ok: false, why: "One of those tickets is already merged into another." };
    const label = `Moved from ticket ${fromId} (${from.channel}, ${whoOf(from)}).`;
    const messages = (await q.query<{ id: number; note: string | null }>(`SELECT id, note FROM messages WHERE conversation_id = $1 ORDER BY id`, [fromId])).rows;
    await q.query(`UPDATE messages SET conversation_id = $2, note = CASE WHEN note IS NULL THEN $3 ELSE note || ' ' || $3 END WHERE conversation_id = $1`, [fromId, intoId, label]);
    const notes = (await q.query<{ id: number }>(`UPDATE notes SET conversation_id = $2 WHERE conversation_id = $1 RETURNING id`, [fromId, intoId])).rows.map((r) => r.id);
    const fromTags = (await q.query<{ tag: string }>(`SELECT tag FROM conversation_tags WHERE conversation_id = $1`, [fromId])).rows.map((r) => r.tag);
    const addedTags: string[] = [];
    for (const t of fromTags) if ((await q.query(`INSERT INTO conversation_tags (account_id, conversation_id, tag) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING RETURNING id`, [staff.accountId, intoId, t])).rows.length) addedTags.push(t);
    // A draft written for the old ticket would go to the old ticket's address; it is set aside, never moved.
    const drafts = (await q.query<{ id: number }>(`UPDATE drafts SET status = 'superseded', settled_at = now() WHERE conversation_id = $1 AND status = 'waiting' RETURNING id`, [fromId])).rows.map((r) => r.id);
    await q.query(`UPDATE conversations SET merged_into = $2, status = 'closed', needs_person = false WHERE id = $1`, [fromId, intoId]);
    // A ticket still waiting for an answer, merged into one that was done, brings that one back to the team: its
    // question would otherwise sit unseen in a solved ticket.
    const done = (s: string) => s === "solved" || s === "closed", reopened = !done(from.status) && done(into.status);
    if (reopened) await q.query(`UPDATE conversations SET status = 'waiting_us', solved_at = NULL WHERE id = $1`, [intoId]);
    await q.query(`UPDATE conversations SET last_message_at = greatest(last_message_at, (SELECT max(created_at) FROM messages WHERE conversation_id = $1)) WHERE id = $1`, [intoId]);
    const mergeId = (await q.query<{ id: number }>(`INSERT INTO merges (account_id, kind, from_id, into_id, detail, user_id) VALUES ($1,'ticket',$2,$3,$4,$5) RETURNING id`,
      [staff.accountId, fromId, intoId, JSON.stringify({ messages: messages.map((m) => ({ id: m.id, note: m.note })), notes, addedTags, drafts, status: from.status, ...(reopened ? { intoStatus: into.status, intoSolvedAt: into.solved_at } : {}) }), staff.userId])).rows[0].id;
    await auditIn(q, staff.accountId, person(staff), "tickets_merged", intoId, { from: fromId, into: intoId, mergeId, messages: messages.length });
    return { ok: true, mergeId };
  });
}

/** Put a merge back exactly: each moved thing returns to where it was. A merge can be undone once. */
export async function undoMerge(staff: Staff, mergeId: number): Promise<Result> {
  return withAccount(staff.accountId, async (q) => {
    const m = (await q.query(`SELECT * FROM merges WHERE id = $1`, [mergeId])).rows[0];
    if (!m) return { ok: false, why: "There is no such merge." };
    if (m.undone_at) return { ok: false, why: "That merge was already undone." };
    const d = m.detail as Record<string, any>;
    if (m.kind === "customer") await undoCustomer(q, m.from_id, m.into_id, d);
    else await undoTicket(q, m.from_id, m.into_id, d);
    await q.query(`UPDATE merges SET undone_at = now() WHERE id = $1`, [mergeId]);
    await auditIn(q, staff.accountId, person(staff), "merge_undone", m.kind === "ticket" ? m.into_id : null, { mergeId, kind: m.kind });
    return { ok: true, mergeId };
  });
}

async function undoCustomer(q: Q, fromId: number, intoId: number, d: Record<string, any>): Promise<void> {
  // Only conversations still with the kept person go back; one moved elsewhere since is left where it is.
  if (d.conversations?.length) await q.query(`UPDATE conversations SET customer_id = $1 WHERE id = ANY($3::int[]) AND customer_id = $2`, [fromId, intoId, d.conversations]);
  if (d.followers?.length) await q.query(`UPDATE customers SET merged_into = $1 WHERE id = ANY($3::int[]) AND merged_into = $2`, [fromId, intoId, d.followers]);
  await q.query(`UPDATE customers SET merged_into = NULL WHERE id = $1`, [fromId]);
  if (d.nameSet) await q.query(`UPDATE customers SET name = NULL WHERE id = $1`, [intoId]);
}

async function undoTicket(q: Q, fromId: number, intoId: number, d: Record<string, any>): Promise<void> {
  for (const m of (d.messages ?? []) as Array<{ id: number; note: string | null }>) await q.query(`UPDATE messages SET conversation_id = $1, note = $3 WHERE id = $2 AND conversation_id = $4`, [fromId, m.id, m.note, intoId]);
  if (d.notes?.length) await q.query(`UPDATE notes SET conversation_id = $1 WHERE id = ANY($2::int[]) AND conversation_id = $3`, [fromId, d.notes, intoId]);
  for (const t of (d.addedTags ?? []) as string[]) await q.query(`DELETE FROM conversation_tags WHERE conversation_id = $1 AND tag = $2`, [intoId, t]);
  // A set-aside draft comes back only if the customer has not written since (a newer draft would have replaced it anyway).
  if (d.drafts?.length) await q.query(`UPDATE drafts SET status = 'waiting', settled_at = NULL WHERE id = ANY($1::int[]) AND status = 'superseded'
    AND NOT EXISTS (SELECT 1 FROM drafts n WHERE n.conversation_id = $2 AND n.status = 'waiting')`, [d.drafts, fromId]);
  await q.query(`UPDATE conversations SET merged_into = NULL, status = $2 WHERE id = $1`, [fromId, d.status ?? "open"]);
  // The kept ticket goes back to done, unless the customer has written to it since.
  if (d.intoStatus) await q.query(`UPDATE conversations SET status = $2, solved_at = $3 WHERE id = $1 AND status = 'waiting_us'
    AND NOT EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id = $1 AND m.sender = 'customer' AND m.created_at > (SELECT created_at FROM merges WHERE kind = 'ticket' AND from_id = $4 AND into_id = $1 ORDER BY id DESC LIMIT 1))`, [intoId, d.intoStatus, d.intoSolvedAt ?? null, fromId]);
}
