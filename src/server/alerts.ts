/**
 * Alerts to staff ("a customer is waiting"). Staff are not customers, so an alert does not pass the send door.
 * In this release an alert is a row the inbox shows. Phone push and email to staff are later tasks behind this function.
 * Carried over in shape from the parent engine's push file (repeat guard); the push carrier itself is not copied.
 */
import { type Q } from "./db";
import { auditIn } from "./audit";

/** The same alert about the same conversation is not raised twice within this window. */
export const REPEAT_WINDOW_MIN = 5;

export async function raiseAlert(q: Q, accountId: number, kind: "new_conversation" | "needs_person" | "new_message", body: string, conversationId: number | null): Promise<boolean> {
  const dup = await q.query(`SELECT 1 FROM alerts WHERE kind = $1 AND conversation_id IS NOT DISTINCT FROM $2 AND created_at > now() - ($3 || ' minutes')::interval LIMIT 1`, [kind, conversationId, String(REPEAT_WINDOW_MIN)]);
  if (dup.rows.length) return false;
  await q.query(`INSERT INTO alerts (account_id, kind, body, conversation_id) VALUES ($1,$2,$3,$4)`, [accountId, kind, body.slice(0, 300), conversationId]);
  await auditIn(q, accountId, { kind: "system" }, "alert_raised", conversationId, { kind });
  return true;
}
