/**
 * The answerer: answers a website visitor from the knowledge base, and drafts replies for a person to approve.
 * It never sends. A draft is a row that waits for a yes; only sendDoor.ts sends.
 * Carried over from the parent engine's visitor chat (rules: answer only from facts, never guess, hand to a person).
 */
import { withAccount, type Row } from "./db";
import { auditIn } from "./audit";
import { conversationById, lastCustomerMessageId, messagesOf, promptTail } from "./conversations";
import { MIN_SCORE, searchIn, type Passage } from "./knowledge";
import { askModel, type ModelAnswer } from "./model";

export type Found = { answer: ModelAnswer; source: Passage | null };

/** Find the passages, then ask. An answer with no passage behind it is never given. */
export async function answerFrom(business: string, kind: "chat" | "draft", question: string, history: Array<{ role: "user" | "assistant"; content: string }>, passages: Passage[], customerName?: string | null): Promise<Found> {
  const good = passages.filter((p) => p.score >= MIN_SCORE);
  const answer = await askModel({ business, kind, question, history, passages: good.map((p) => ({ title: p.title, passage: p.passage })), customerName });
  return { answer, source: answer.knew ? good[0] ?? null : null };
}

/** Write a draft reply to the last customer message. Any older waiting draft by the model is replaced. */
export async function makeDraft(account: { id: number; name: string }, conversationId: number): Promise<number | null> {
  const ctx = await withAccount(account.id, async (q) => {
    const c = await conversationById(q, conversationId);
    if (!c) return null;
    const rows = await messagesOf(q, conversationId);
    const inReplyTo = await lastCustomerMessageId(q, conversationId);
    const last = [...rows].reverse().find((r) => r.sender === "customer");
    if (!last || inReplyTo == null) return null;
    return { c, rows, inReplyTo, question: last.body as string, passages: await searchIn(q, last.body) };
  });
  if (!ctx) return null;
  // The model is asked outside any transaction, so a slow model never holds the database.
  const found = await answerFrom(account.name, "draft", ctx.question, promptTail(ctx.rows as Row[] as Array<{ sender: string; body: string }>), ctx.passages, ctx.c.visitor_name);
  return withAccount(account.id, async (q) => {
    await q.query(`UPDATE drafts SET status = 'superseded', settled_at = now() WHERE conversation_id = $1 AND status = 'waiting' AND made_by = 'model'`, [conversationId]);
    const id = (await q.query<{ id: number }>(
      `INSERT INTO drafts (account_id, conversation_id, in_reply_to, body, made_by, source_article_id, source_passage) VALUES ($1,$2,$3,$4,'model',$5,$6) RETURNING id`,
      [account.id, conversationId, ctx.inReplyTo, found.answer.text, found.source?.articleId ?? null, found.source?.passage ?? null])).rows[0].id;
    await auditIn(q, account.id, { kind: "model" }, "draft_made", conversationId, { draftId: id, by: found.answer.by, knew: found.answer.knew, articleId: found.source?.articleId ?? null });
    return id;
  });
}

/** A visitor asking for a person. Narrow on purpose; anything else still reaches the inbox for a person to see. */
export function asksForPerson(text: string): boolean {
  return /\b(human|real person|a person|an agent|someone (real|on your team)|representative|speak (to|with) (someone|somebody|a manager)|talk (to|with) (someone|somebody|a manager))\b/i.test(text);
}
