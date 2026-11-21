/** The audit trail: who did what, and when. Written in the same transaction as the thing it records where possible. */
import { withAccount, type Q } from "./db";

export type Actor = { kind: "person"; userId: number } | { kind: "model" } | { kind: "customer" } | { kind: "system" };
export const actorText = (a: Actor): string => (a.kind === "person" ? `person:${a.userId}` : a.kind);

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
  | "person_added" | "role_changed" | "person_deactivated" | "signed_out_everywhere" | "two_step_on" | "two_step_off" | "sso_saved" | "session_rules_saved" | "refused_by_role"
  | "retention_deleted" | "person_deleted" | "person_exported" | "audit_exported";

export async function auditIn(q: Q, accountId: number, actor: Actor, action: AuditAction, conversationId: number | null, detail: Record<string, unknown> = {}): Promise<void> {
  await q.query(`INSERT INTO audit (account_id, actor, action, conversation_id, detail) VALUES ($1,$2,$3,$4,$5)`,
    [accountId, actorText(actor), action, conversationId, JSON.stringify(detail)]);
}

export async function audit(accountId: number, actor: Actor, action: AuditAction, conversationId: number | null, detail: Record<string, unknown> = {}): Promise<void> {
  await withAccount(accountId, (q) => auditIn(q, accountId, actor, action, conversationId, detail));
}

export async function auditFor(accountId: number, limit = 200) {
  return (await withAccount(accountId, (q) => q.query(`SELECT id, at, actor, action, conversation_id, detail FROM audit ORDER BY id DESC LIMIT $1`, [limit]))).rows;
}
