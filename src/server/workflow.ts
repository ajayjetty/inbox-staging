/** Smaller desk tools: who else is looking at a ticket, snooze, junk, and a summary of a long thread. */
import { withAccount } from "./db";
import { auditIn } from "./audit";
import { messagesOf } from "./conversations";
import { summarise } from "./model";
import type { Staff } from "./auth";

const person = (s: Staff) => ({ kind: "person" as const, userId: s.userId });

/** Who is looking at which ticket. Kept in memory: it is a hint for people, not a lock. The lock is the reply claim. */
const viewing = new Map<string, Map<number, { name: string; at: number }>>();
export const VIEWING_MS = 20_000;
export function nowViewing(staff: Staff, conversationId: number, now = Date.now()): Array<{ id: number; name: string }> {
  const key = `${staff.accountId}:${conversationId}`;
  const m = viewing.get(key) ?? new Map();
  m.set(staff.userId, { name: staff.name, at: now });
  for (const [id, v] of m) if (now - v.at > VIEWING_MS) m.delete(id);
  viewing.set(key, m);
  if (viewing.size > 5000) viewing.clear();
  return [...m].filter(([id]) => id !== staff.userId).map(([id, v]) => ({ id, name: v.name }));
}

export async function snooze(staff: Staff, conversationId: number, until: string | null, now = new Date()): Promise<{ ok: boolean; why?: string }> {
  let at: Date | null = null;
  if (until) {
    at = new Date(until);
    if (Number.isNaN(at.getTime())) return { ok: false, why: "That time could not be read." };
    if (at.getTime() <= now.getTime()) return { ok: false, why: "Pick a time in the future." };
  }
  return withAccount(staff.accountId, async (q) => {
    const c = (await q.query(`UPDATE conversations SET snoozed_until = $2 WHERE id = $1 RETURNING id`, [conversationId, at])).rows[0];
    if (!c) return { ok: false, why: "There is no such conversation." };
    await auditIn(q, staff.accountId, person(staff), at ? "snoozed" : "unsnoozed", conversationId, at ? { until: at.toISOString() } : {});
    return { ok: true };
  });
}

/** Junk: out of the list, no drafts, no alerts. Nothing is deleted, and it can be put back. */
export async function markJunk(staff: Staff, conversationId: number, junk: boolean): Promise<{ ok: boolean; why?: string }> {
  return withAccount(staff.accountId, async (q) => {
    const c = (await q.query(`UPDATE conversations SET junk = $2, needs_person = CASE WHEN $2 THEN false ELSE needs_person END WHERE id = $1 RETURNING id`, [conversationId, junk])).rows[0];
    if (!c) return { ok: false, why: "There is no such conversation." };
    if (junk) await q.query(`UPDATE drafts SET status = 'discarded', settled_at = now() WHERE conversation_id = $1 AND status = 'waiting'`, [conversationId]);
    await auditIn(q, staff.accountId, person(staff), junk ? "marked_junk" : "unmarked_junk", conversationId, {});
    return { ok: true };
  });
}

/** A summary of the thread, written by the model (or the stand-in), kept on the ticket and marked as such. It is for the team; it is never sent. */
export async function makeSummary(staff: Staff, conversationId: number): Promise<{ ok: boolean; why?: string; summary?: string; by?: string }> {
  const rows = await withAccount(staff.accountId, async (q) => ((await q.query(`SELECT 1 FROM conversations WHERE id = $1`, [conversationId])).rows.length ? messagesOf(q, conversationId) : null));
  if (!rows) return { ok: false, why: "There is no such conversation." };
  const out = await summarise(staff.accountName, rows.filter((r) => r.sender !== "system").map((r) => ({ sender: r.sender as string, body: r.body as string })), { accountId: staff.accountId, conversationId, kind: "summary" });
  await withAccount(staff.accountId, async (q) => {
    await q.query(`UPDATE conversations SET summary = $2, summary_at = now() WHERE id = $1`, [conversationId, out.text]);
    await auditIn(q, staff.accountId, { kind: "model" }, "summary_made", conversationId, { by: out.by, askedBy: staff.userId });
  });
  return { ok: true, summary: out.text, by: out.by };
}
