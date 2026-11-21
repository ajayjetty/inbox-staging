/**
 * What a signed-in person does on the desk: read conversations, approve or edit a draft and send it, write their own
 * reply, discard a draft, take a chat over from the AI, hand it back. Each of these is one function here, used by the
 * staff API and by the tests.
 */
import { withAccount, type Row } from "./db";
import { auditIn } from "./audit";
import { addMessage, conversationById, lastCustomerMessageId, messagesOf } from "./conversations";
import { replySubject } from "./emailAddress";
import { sendToCustomer, type DoorResult } from "./sendDoor";
import type { Staff } from "./auth";

export async function readConversation(staff: Staff, id: number) {
  return withAccount(staff.accountId, async (q) => {
    const c = await conversationById(q, id);
    if (!c) return null;
    await q.query(`UPDATE conversations SET seen_at = now() WHERE id = $1`, [id]);
    await q.query(`UPDATE alerts SET seen = true WHERE conversation_id = $1`, [id]);
    const messages = await messagesOf(q, id);
    const drafts = (await q.query(`SELECT d.id, d.body, d.made_by, d.status, d.source_passage, d.source_article_id, d.unsupported, a.title AS source_title, d.created_at
      FROM drafts d LEFT JOIN articles a ON a.id = d.source_article_id WHERE d.conversation_id = $1 AND d.status = 'waiting' ORDER BY d.id DESC`, [id])).rows;
    const cust = c.customer_id ? (await q.query(`SELECT opt_out_email, opt_out_text FROM customers WHERE id = $1`, [c.customer_id])).rows[0] : null;
    const { targetsForTicket } = await import("./targets");
    return { conversation: c, messages, drafts, targets: await targetsForTicket(q, id, new Date()), optedOut: !!cust && ((c.channel === "email" && cust.opt_out_email) || (c.channel === "text" && cust.opt_out_text)) };
  });
}

function addressOf(c: Row): string {
  return c.channel === "email" ? c.visitor_email ?? "" : c.channel === "text" ? c.visitor_phone ?? "" : c.visitor_key;
}

/**
 * The yes. A person presses Send on a draft, with or without changing the words. The yes is written first, then the
 * door is asked to send exactly the words that were approved.
 */
export async function approveAndSend(staff: Staff, draftId: number, editedBody?: string, sendAnyway = false): Promise<DoorResult & { conversationId?: number; collision?: { by: string } }> {
  const got = await withAccount(staff.accountId, async (q) => {
    const d = (await q.query(`SELECT * FROM drafts WHERE id = $1`, [draftId])).rows[0];
    if (!d) return { error: "There is no such draft." } as const;
    if (d.status !== "waiting") return { error: d.status === "sent" ? "This draft was already sent." : "This draft is no longer waiting.", already: d.status === "sent", conversationId: d.conversation_id as number } as const;
    const c = await conversationById(q, d.conversation_id);
    if (!c) return { error: "There is no such conversation." } as const;
    const body = (editedBody ?? d.body).trim();
    if (!body) return { error: "The message is empty." } as const;
    if (body !== d.body) {
      await q.query(`UPDATE drafts SET body = $2 WHERE id = $1`, [draftId, body]);
      await auditIn(q, staff.accountId, { kind: "person", userId: staff.userId }, "draft_edited", c.id, { draftId });
    }
    await q.query(`UPDATE drafts SET approved_by = $2 WHERE id = $1`, [draftId, staff.userId]);
    await auditIn(q, staff.accountId, { kind: "person", userId: staff.userId }, "yes_given", c.id, { draftId, madeBy: d.made_by });
    // A reply answers the newest customer message at the moment of the yes.
    const inReplyTo = await lastCustomerMessageId(q, c.id);
    // Two people answering the same customer message: the first to say yes holds the claim. The second is told who
    // is replying and nothing is sent, unless they say "send anyway" after seeing that.
    const claim = await q.query(`INSERT INTO reply_claims (account_id, conversation_id, in_reply_to, user_id, user_name) VALUES ($1,$2,$3,$4,$5)
      ON CONFLICT (conversation_id, in_reply_to) DO NOTHING RETURNING id`, [staff.accountId, c.id, inReplyTo ?? 0, staff.userId, staff.name]);
    if (!claim.rows.length && !sendAnyway) {
      const held = (await q.query<{ user_id: number; user_name: string }>(`SELECT user_id, user_name FROM reply_claims WHERE conversation_id = $1 AND in_reply_to = $2`, [c.id, inReplyTo ?? 0])).rows[0];
      if (held && held.user_id !== staff.userId) {
        await q.query(`UPDATE drafts SET approved_by = NULL WHERE id = $1`, [draftId]);
        await auditIn(q, staff.accountId, { kind: "person", userId: staff.userId }, "reply_collision", c.id, { draftId, heldBy: held.user_id });
        return { error: `Nothing was sent: ${held.user_name} is already replying to this message. Read their reply first, then send again if yours is still needed.`, collision: { by: held.user_name }, conversationId: c.id as number } as const;
      }
    }
    return { c, body, inReplyTo, claimed: claim.rows.length > 0 } as const;
  });
  if ("error" in got) return { sent: false, refused: got.error, already: "already" in got ? got.already : undefined, conversationId: "conversationId" in got ? got.conversationId : undefined, collision: "collision" in got ? got.collision : undefined };
  const { c, body, inReplyTo } = got;
  const res = await sendToCustomer({
    account: { id: staff.accountId, name: staff.accountName, text_line: staff.textLine },
    approval: { by: "pressed", userId: staff.userId, draftId },
    channel: c.channel, to: addressOf(c), body, conversationId: c.id, inReplyTo,
    subject: c.channel === "email" ? replySubject(c.subject, staff.accountName) : undefined,
  });
  if (res.sent) {
    await withAccount(staff.accountId, async (q) => {
      // Only the request that really sent writes the message into the thread.
      const done = await q.query(`UPDATE drafts SET status = 'sent', settled_at = now() WHERE id = $1 AND status = 'waiting' RETURNING id`, [draftId]);
      if (!done.rows.length) return;
      await addMessage(q, c as { id: number; account_id: number }, "person", body);
      const madeBy = (await q.query<{ made_by: string }>(`SELECT made_by FROM drafts WHERE id = $1`, [draftId])).rows[0]?.made_by;
      if (madeBy === "system") {
        // The satisfaction question: the ticket stays solved, and the asking is recorded.
        await q.query(`UPDATE conversations SET csat_asked_at = now(), status = 'solved' WHERE id = $1`, [c.id]);
        await auditIn(q, staff.accountId, { kind: "person", userId: staff.userId }, "satisfaction_asked", c.id, { draftId });
        return;
      }
      await q.query(`UPDATE conversations SET needs_person = false, status = 'waiting_customer' WHERE id = $1`, [c.id]);
      await q.query(`UPDATE drafts SET status = 'superseded', settled_at = now() WHERE conversation_id = $1 AND status = 'waiting'`, [c.id]);
    });
  }
  // A reply that did not go gives the claim back, so a colleague is not blocked by a failed send.
  if (!res.sent && !res.already && got.claimed) await withAccount(staff.accountId, (q) => q.query(`DELETE FROM reply_claims WHERE conversation_id = $1 AND in_reply_to = $2 AND user_id = $3`, [c.id, inReplyTo ?? 0, staff.userId]));
  return { ...res, conversationId: c.id };
}

/** A person writes their own reply. It becomes a draft by a person and goes through the same yes and the same door. */
export async function replyAsPerson(staff: Staff, conversationId: number, body: string, sendAnyway = false): Promise<DoorResult & { conversationId?: number; collision?: { by: string } }> {
  const text = String(body ?? "").trim();
  if (!text) return { sent: false, refused: "The message is empty." };
  const draftId = await withAccount(staff.accountId, async (q) => {
    const c = await conversationById(q, conversationId);
    if (!c) return null;
    const inReplyTo = await lastCustomerMessageId(q, conversationId);
    // Pressing Send twice on the same words reuses the same draft, so the ledger sees one message.
    const same = (await q.query<{ id: number }>(`SELECT id FROM drafts WHERE conversation_id = $1 AND made_by = 'person' AND body = $2 AND in_reply_to IS NOT DISTINCT FROM $3 ORDER BY id DESC LIMIT 1`, [conversationId, text, inReplyTo])).rows[0];
    if (same) return same.id;
    return (await q.query<{ id: number }>(`INSERT INTO drafts (account_id, conversation_id, in_reply_to, body, made_by) VALUES ($1,$2,$3,$4,'person') RETURNING id`, [staff.accountId, conversationId, inReplyTo, text])).rows[0].id;
  });
  if (draftId == null) return { sent: false, refused: "There is no such conversation." };
  return approveAndSend(staff, draftId, undefined, sendAnyway);
}

export async function discardDraft(staff: Staff, draftId: number): Promise<boolean> {
  return withAccount(staff.accountId, async (q) => {
    const d = (await q.query(`UPDATE drafts SET status = 'discarded', settled_at = now() WHERE id = $1 AND status = 'waiting' RETURNING conversation_id`, [draftId])).rows[0];
    if (!d) return false;
    await auditIn(q, staff.accountId, { kind: "person", userId: staff.userId }, "draft_discarded", d.conversation_id, { draftId });
    return true;
  });
}

/** A person takes the conversation: the AI stops answering in it until it is handed back. */
export async function takeOver(staff: Staff, conversationId: number, take: boolean): Promise<boolean> {
  return withAccount(staff.accountId, async (q) => {
    const c = (await q.query(`UPDATE conversations SET taken_over_by = $2, ai_paused = $3, needs_person = CASE WHEN $3 THEN needs_person ELSE false END WHERE id = $1 RETURNING id`,
      [conversationId, take ? staff.userId : null, take])).rows[0];
    if (!c) return false;
    await auditIn(q, staff.accountId, { kind: "person", userId: staff.userId }, take ? "taken_over" : "handed_back", conversationId, {});
    return true;
  });
}

