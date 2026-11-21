/**
 * The satisfaction question. When a person solves a ticket, and the account has switched this on, a question is
 * prepared as a DRAFT. It goes only when a person presses Send, through the same door as every other message, so
 * opt-outs and send-once apply to it too. A reply that is just a number from 1 to 5 is recorded and the ticket stays solved.
 */
import { type Q } from "./db";
import { auditIn } from "./audit";
import { lastCustomerMessageId } from "./conversations";
import { settingsIn } from "./settings";

export const questionFor = (business: string): string => `Thanks for getting in touch with ${business}. How did we do? Reply with a number from 1 (poor) to 5 (great).`;

/** A message that is only a rating: "5", "4/5", "5 stars", "3 out of 5". Anything with more to say is a normal message. */
export function ratingIn(text: string): number | null {
  const m = /^\s*([1-5])\s*(?:\/\s*5|out of 5|stars?)?\s*[.!]?\s*$/i.exec(String(text ?? ""));
  return m ? Number(m[1]) : null;
}

export async function recordRating(q: Q, accountId: number, conversationId: number, rating: number): Promise<void> {
  await q.query(`UPDATE conversations SET csat = $2, status = 'solved', solved_at = coalesce(solved_at, now()) WHERE id = $1`, [conversationId, rating]);
  await auditIn(q, accountId, { kind: "customer" }, "satisfaction_given", conversationId, { rating });
}

/** Called when a ticket is solved. Makes the draft once per ticket, for email and text only. Never sends. */
export async function prepareQuestion(q: Q, accountId: number, business: string, conversationId: number): Promise<number | null> {
  if (!(await settingsIn(q)).askSatisfaction) return null;
  const c = (await q.query(`SELECT channel, csat, csat_asked_at FROM conversations WHERE id = $1`, [conversationId])).rows[0];
  if (!c || c.channel === "web" || c.csat != null || c.csat_asked_at) return null;
  if ((await q.query(`SELECT 1 FROM drafts WHERE conversation_id = $1 AND made_by = 'system' AND status IN ('waiting','sent')`, [conversationId])).rows.length) return null;
  const id = (await q.query<{ id: number }>(`INSERT INTO drafts (account_id, conversation_id, in_reply_to, body, made_by) VALUES ($1,$2,$3,$4,'system') RETURNING id`,
    [accountId, conversationId, await lastCustomerMessageId(q, conversationId), questionFor(business)])).rows[0].id;
  return id;
}
