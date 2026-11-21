/**
 * The answerer: answers a website visitor from the knowledge base, and drafts replies for a person to approve.
 * It never sends. A draft is a row that waits for a yes; only sendDoor.ts sends.
 * Carried over from the parent engine's visitor chat (rules: answer only from facts, never guess, hand to a person).
 */
import { withAccount, type Row } from "./db";
import { auditIn } from "./audit";
import { conversationById, lastCustomerMessageId, messagesOf, promptTail } from "./conversations";
import { lexemesOf, MIN_SCORE, searchIn, sentencesOf, type Passage } from "./knowledge";
import { askModel, standIn, type ModelAnswer } from "./model";

export type Found = { answer: ModelAnswer; source: Passage | null; refused?: string; unsupported?: string[] };

/** A sentence needs at least this share of its words to be found in the passages it was given. */
export const MIN_SUPPORT = 0.6;

/**
 * The check in code after a real model answers: is each sentence backed by the passages? Returns the sentences that
 * are not. A number (a price, a date, a count of days) that is not in the passages is always unsupported, however
 * well the rest of the sentence matches.
 */
export async function unsupportedSentences(accountId: number, answer: string, passages: Passage[]): Promise<string[]> {
  const sentences = sentencesOf(answer);
  if (!sentences.length) return [];
  const source = passages.map((p) => `${p.title}. ${p.passage}`).join(" ");
  const lex = await withAccount(accountId, (q) => lexemesOf(q, [source, ...sentences]));
  const have = new Set(lex[0] ?? []);
  const numbersIn = (t: string) => t.match(/\d+(?:[.,]\d+)*/g) ?? [];
  const sourceNumbers = new Set(numbersIn(source));
  const bad: string[] = [];
  sentences.forEach((sentence, i) => {
    const words = lex[i + 1] ?? [];
    if (numbersIn(sentence).some((n) => !sourceNumbers.has(n))) { bad.push(sentence); return; }
    // Very short sentences ("Thanks for asking") carry no claim worth checking.
    if (words.length < 3) return;
    const hit = words.filter((w) => have.has(w)).length / words.length;
    if (hit < MIN_SUPPORT) bad.push(sentence);
  });
  return bad;
}

/**
 * Find the passages, then ask. An answer with no passage behind it is never given. When a real model wrote the
 * answer, it is checked against the passages in code: a website chat answer with an unsupported sentence is replaced
 * by "I do not know"; a draft keeps its words but lists the unsupported sentences for the person who reads it.
 */
export async function answerFrom(account: { id: number; name: string }, kind: "chat" | "draft", question: string, history: Array<{ role: "user" | "assistant"; content: string }>, passages: Passage[], customerName?: string | null): Promise<Found> {
  const good = passages.filter((p) => p.score >= MIN_SCORE);
  const answer = await askModel({ business: account.name, kind, question, history, passages: good.map((p) => ({ title: p.title, passage: p.passage })), customerName });
  if (!answer.knew) return { answer, source: null };
  if (answer.by === "model") {
    const bad = await unsupportedSentences(account.id, answer.text, good);
    if (bad.length && kind === "chat") return { answer: { ...standIn({ business: account.name, kind, question, history, passages: [] }), by: "model" }, source: null, refused: "the model's answer said something the articles do not say", unsupported: bad };
    if (bad.length) return { answer, source: good[0] ?? null, unsupported: bad };
  }
  return { answer, source: good[0] ?? null };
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
  const found = await answerFrom(account, "draft", ctx.question, promptTail(ctx.rows as Row[] as Array<{ sender: string; body: string }>), ctx.passages, ctx.c.visitor_name);
  return withAccount(account.id, async (q) => {
    await q.query(`UPDATE drafts SET status = 'superseded', settled_at = now() WHERE conversation_id = $1 AND status = 'waiting' AND made_by = 'model'`, [conversationId]);
    const id = (await q.query<{ id: number }>(
      `INSERT INTO drafts (account_id, conversation_id, in_reply_to, body, made_by, source_article_id, source_passage) VALUES ($1,$2,$3,$4,'model',$5,$6) RETURNING id`,
      [account.id, conversationId, ctx.inReplyTo, found.answer.text, found.source?.articleId ?? null, found.source?.passage ?? null])).rows[0].id;
    if (found.unsupported?.length) await q.query(`UPDATE drafts SET unsupported = $2 WHERE id = $1`, [id, found.unsupported]);
    await auditIn(q, account.id, { kind: "model" }, "draft_made", conversationId, { draftId: id, by: found.answer.by, knew: found.answer.knew, articleId: found.source?.articleId ?? null, unsupported: found.unsupported?.length ?? 0 });
    return id;
  });
}

/** A visitor asking for a person. Narrow on purpose; anything else still reaches the inbox for a person to see. */
export function asksForPerson(text: string): boolean {
  return /\b(human|real person|a person|an agent|someone (real|on your team)|representative|speak (to|with) (someone|somebody|a manager)|talk (to|with) (someone|somebody|a manager))\b/i.test(text);
}
