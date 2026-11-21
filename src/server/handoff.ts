/**
 * Hand-off from the AI to a person. The customer is told plainly, with a promise the desk can keep. The person who
 * picks the chat up gets a short summary and the facts already gathered, so the customer is not asked twice.
 */
import { type Q, type Row } from "./db";
import { auditIn } from "./audit";
import { isOpen, nextOpening, sayWhen, type Schedule } from "./hours";
import { standInSummary } from "./model";

export type HandoffReason = "did_not_know" | "asked_for_person" | "upset" | "topic" | "answer_refused" | "approval_mode";
export const REASON_TEXT: Record<HandoffReason, string> = {
  did_not_know: "No article covered the question.",
  asked_for_person: "The customer asked for a person.",
  upset: "The customer sounds upset.",
  topic: "The message is about a topic your rules send to a person.",
  answer_refused: "The AI's answer did not pass the checks, so it was not shown.",
  approval_mode: "Your account approves every chat answer.",
};

/**
 * A customer who sounds upset. Narrow on purpose: it looks for plain words of anger or complaint, and for shouting.
 * A miss is not a failure: the message still reaches the inbox, and the AI still may not say anything unsupported.
 */
const UPSET = [
  /\b(ridiculous|unacceptable|outrageous|disgraceful|appalling|useless|pathetic|furious|livid|fuming|disgusted)\b/i,
  /\b(worst|terrible|awful|horrible|shocking)\s+(service|experience|support|company|shop|customer service)\b/i,
  /\b(this is|that is|it is|you are|you're)\s+(a\s+)?(joke|disgrace|scam|rip[\s-]?off)\b/i,
  /\b(i am|i'm|im)\s+(so\s+|very\s+|really\s+|extremely\s+)?(angry|upset|annoyed|fed up|sick of|frustrated)\b/i,
  /\b(make|file|lodge|raise)\s+a\s+(formal\s+)?complaint\b/i,
  /\bi\s+want\s+to\s+complain\b/i,
  /\b(never|not)\s+(buying|shopping|ordering|coming)\s+(from|with|to|back)\b/i,
  /\b(sue|lawyer|solicitor|trading standards|chargeback)\b/i,
];
export function isUpset(text: string): boolean {
  const t = String(text ?? "");
  if (UPSET.some((r) => r.test(t))) return true;
  // Shouting: a message of some length that is nearly all capitals, or one with a run of exclamation marks.
  const letters = t.replace(/[^A-Za-z]/g, "");
  if (letters.length >= 12 && letters.replace(/[^A-Z]/g, "").length / letters.length > 0.8) return true;
  return /!{3,}/.test(t);
}

/** The line added to what the customer is told when the desk is closed. It names the next opening, not a reply time. */
export function closedLine(s: Schedule, now: Date): string {
  if (isOpen(s, now)) return "";
  const opens = nextOpening(s, now);
  return opens ? ` We are closed right now and open again ${sayWhen(opens, s.timezone, now)}.` : " We are closed right now.";
}

/** Write the hand-off onto the ticket: why, a summary of the thread so far, and the facts gathered. */
export async function recordHandoff(q: Q, accountId: number, c: Row, reason: HandoffReason, question: string, looked: string[], now: Date): Promise<void> {
  const fresh = (await q.query(`SELECT visitor_name, visitor_email, visitor_phone, channel FROM conversations WHERE id = $1`, [c.id])).rows[0] ?? c;
  const msgs = (await q.query<{ sender: string; body: string }>(`SELECT sender, body FROM messages WHERE conversation_id = $1 AND sender <> 'system' ORDER BY id`, [c.id])).rows;
  const handoff = {
    reason, why: REASON_TEXT[reason], at: now.toISOString(),
    summary: standInSummary(msgs),
    facts: { name: fresh.visitor_name ?? null, email: fresh.visitor_email ?? null, phone: fresh.visitor_phone ?? null, question: question.slice(0, 500), articlesLookedAt: [...new Set(looked)].slice(0, 5), canBeReachedBy: fresh.visitor_email ? "email" : fresh.visitor_phone ? "text" : "the chat window only" },
  };
  await q.query(`UPDATE conversations SET handoff = $2, needs_person = true WHERE id = $1`, [c.id, JSON.stringify(handoff)]);
  await auditIn(q, accountId, { kind: "system" }, "handed_off", c.id, { reason });
}
