/** The audit trail: who did what, and when. Written in the same transaction as the thing it records where possible. */
import { createHash } from "node:crypto";
import { requestId } from "./requestContext";
import { withAccount, type Q } from "./db";

export type Actor = { kind: "person"; userId: number } | { kind: "model" } | { kind: "customer" } | { kind: "system" };
const actorText = (a: Actor): string => (a.kind === "person" ? `person:${a.userId}` : a.kind);

export type AuditAction =
  | "message_in" | "ai_answered" | "ai_did_not_know" | "draft_made" | "draft_edited" | "draft_discarded"
  | "yes_given" | "sent" | "send_refused" | "send_skipped_duplicate" | "send_failed"
  | "opted_out" | "taken_over" | "handed_back" | "status_changed" | "inbound_refused" | "alert_raised"
  | "article_saved" | "signed_in" | "assigned" | "priority_set" | "tag_added" | "tag_removed" | "note_added"
  | "customers_merged" | "tickets_merged" | "merge_undone" | "snoozed" | "unsnoozed" | "marked_junk" | "unmarked_junk" | "summary_made" | "reply_collision"
  | "article_restored" | "article_imported" | "ai_answer_refused" | "answer_marked_wrong" | "review_closed" | "rules_saved"
  | "routed" | "team_saved" | "routing_rule_saved" | "settings_saved" | "target_warning" | "target_missed" | "escalated" | "handed_off" | "suggestion_accepted" | "satisfaction_asked" | "satisfaction_given"
  | "mailbox_saved" | "mailbox_checked" | "bounced" | "unsubscribed" | "signature_saved" | "ack_approved" | "ack_sent" | "send_scheduled" | "send_undone" | "attachment_refused"
  | "consent_recorded" | "consent_revoked" | "opted_back_in" | "stop_confirmation_approved" | "stop_confirmed" | "delivery_update"
  | "action_proposed" | "action_approved" | "action_done" | "action_failed" | "action_cancelled" | "action_refused" | "limit_saved" | "connector_saved" | "webhook_saved" | "field_saved" | "customer_field_set" | "form_saved" | "form_filled" | "sample_scored" | "thanked"
  | "account_created" | "password_changed" | "person_added" | "role_changed" | "person_deactivated" | "signed_out_everywhere" | "two_step_on" | "two_step_off" | "sso_saved" | "session_rules_saved" | "refused_by_role"
  | "example_loaded" | "example_removed" | "history_imported" | "api_key_created" | "api_key_revoked" | "person_erased" | "person_purged" | "person_restored" | "retention_deleted" | "person_deleted" | "person_exported" | "audit_exported";

/** What a row's hash covers: the row before it, and everything the row says. */
function rowHash(prev: string | null, r: { accountId: number; at: string; actor: string; action: string; conversationId: number | null; detailText: string }): string {
  return createHash("sha256").update([prev ?? "start", r.accountId, r.at, r.actor, r.action, r.conversationId ?? "", r.detailText].join("\u001f")).digest("hex");
}

/**
 * Write one row. Each row carries the hash of the row before it in the same account, so a row that is later
 * changed, or removed from the middle, no longer fits the chain and `verifyAudit` says where.
 */
export async function auditIn(q: Q, accountId: number, actor: Actor, action: AuditAction, conversationId: number | null, detail: Record<string, unknown> = {}): Promise<void> {
  const prev = (await q.query<{ hash: string | null }>(`SELECT hash FROM audit WHERE account_id = $1 ORDER BY id DESC LIMIT 1`, [accountId])).rows[0]?.hash ?? null;
  const at = new Date().toISOString(), detailText = JSON.stringify(detail), who = actorText(actor);
  await q.query(`INSERT INTO audit (account_id, at, actor, action, conversation_id, detail, detail_text, prev_hash, hash, request_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [accountId, at, who, action, conversationId, detailText, detailText, prev, rowHash(prev, { accountId, at, actor: who, action, conversationId, detailText }), requestId()]);
}

export type AuditCheck = { ok: boolean; rows: number; erased: number; head: string | null; firstBadId?: number; why?: string };

/**
 * Walk the chain from the first row and check every link. A row erased on purpose (a person's data was deleted, or
 * a conversation passed its retention time) keeps its hash and its place, and must be named by the erasure event
 * that blanked it. What this cannot see: rows cut off the END of the trail. Keep the `head` value from an export
 * somewhere else, and a shorter trail will no longer end in it.
 */
export async function verifyAudit(accountId: number): Promise<AuditCheck> {
  return withAccount(accountId, async (q) => {
    const rows = (await q.query(`SELECT id, at, actor, action, conversation_id, detail, detail_text, prev_hash, hash, erased FROM audit ORDER BY id`)).rows;
    const allowed = new Set<number>();
    for (const r of rows) if (r.action === "person_purged" || r.action === "person_deleted" || r.action === "retention_deleted" || r.action === "example_removed") for (const id of (r.detail?.auditRows ?? []) as number[]) allowed.add(id);
    let prev: string | null = null, erased = 0;
    for (const r of rows) {
      const bad = (why: string): AuditCheck => ({ ok: false, rows: rows.length, erased, head: null, firstBadId: r.id, why });
      if ((r.prev_hash ?? null) !== prev) return bad("this row does not follow the row before it: a row was removed or changed");
      if (r.erased) {
        if (!allowed.has(r.id)) return bad("this row was blanked, but no erasure on record names it");
        erased++;
      } else {
        const at = new Date(r.at).toISOString();
        if (r.hash !== rowHash(prev, { accountId, at, actor: r.actor, action: r.action, conversationId: r.conversation_id, detailText: r.detail_text ?? "" })) return bad("this row was changed after it was written");
        // The readable copy of the detail must say the same as the hashed text.
        if (JSON.stringify(sortKeys(r.detail)) !== JSON.stringify(sortKeys(JSON.parse(r.detail_text ?? "{}")))) return bad("this row's detail was changed after it was written");
      }
      prev = r.hash;
    }
    return { ok: true, rows: rows.length, erased, head: prev };
  });
}
function sortKeys(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === "object") return Object.fromEntries(Object.keys(v as object).sort().map((k) => [k, sortKeys((v as Record<string, unknown>)[k])]));
  return v;
}

/** Blank the detail of audit rows that hold a person's data. The rows keep their place and their hash. Returns the ids. */
export async function blankAuditRows(q: Q, conversationIds: number[]): Promise<number[]> {
  if (!conversationIds.length) return [];
  return (await q.query<{ id: number }>(`UPDATE audit SET detail = '{"erased":true}'::jsonb, detail_text = NULL, erased = true WHERE conversation_id = ANY($1::int[]) AND NOT erased RETURNING id`, [conversationIds])).rows.map((r) => r.id).sort((a, b) => a - b);
}

/** The whole trail with its hashes, for keeping somewhere else. */
export async function exportAudit(accountId: number): Promise<{ head: string | null; rows: Array<Record<string, unknown>> }> {
  const rows = (await withAccount(accountId, (q) => q.query(`SELECT id, at, actor, action, conversation_id, detail, prev_hash, hash, erased FROM audit ORDER BY id`))).rows;
  return { head: rows.length ? rows[rows.length - 1].hash : null, rows };
}

export async function audit(accountId: number, actor: Actor, action: AuditAction, conversationId: number | null, detail: Record<string, unknown> = {}): Promise<void> {
  await withAccount(accountId, (q) => auditIn(q, accountId, actor, action, conversationId, detail));
}

export async function auditFor(accountId: number, limit = 200) {
  return (await withAccount(accountId, (q) => q.query(`SELECT id, at, actor, action, conversation_id, detail FROM audit ORDER BY id DESC LIMIT $1`, [limit]))).rows;
}
