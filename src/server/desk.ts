/**
 * What a signed-in person does on the desk: read conversations, approve or edit a draft and send it, write their own
 * reply, discard a draft, take a chat over from the AI, hand it back. Each of these is one function here, used by the
 * staff API and by the tests.
 */
import { withAccount, type Q, type Row } from "./db";
import { attachmentRefusal, MAX_ATTACHMENTS, safeFilename } from "./emailParse";
import { channelByName, channelLabel } from "./channels";
import { emitLater } from "./events";
import { lineFor } from "./inbound";
import { auditIn } from "./audit";
import { addMessage, conversationById, lastCustomerMessageId, messagesOf } from "./conversations";
import { replySubject } from "./emailAddress";
import { sendToCustomer, type DoorResult } from "./sendDoor";
import { sendKeyOf, triedBefore } from "./sendLedger";
import { redact } from "./privacy";
import type { Staff } from "./auth";

export async function readConversation(staff: Staff, id: number) {
  return withAccount(staff.accountId, async (q) => {
    const c = await conversationById(q, id);
    if (!c) return null;
    await q.query(`UPDATE conversations SET seen_at = now() WHERE id = $1`, [id]);
    await q.query(`UPDATE alerts SET seen = true WHERE conversation_id = $1`, [id]);
    const messages = await messagesOf(q, id);
    const drafts = (await q.query(`SELECT d.id, d.body, d.made_by, d.status, d.source_passage, d.source_article_id, d.unsupported, d.checked_text, d.translated_to, a.title AS source_title, d.created_at,
        (SELECT coalesce(json_agg(json_build_object('id', f.id, 'filename', f.filename, 'size', f.size) ORDER BY f.id), '[]'::json) FROM attachments f WHERE f.draft_id = d.id AND f.message_id IS NULL) AS files
      FROM drafts d LEFT JOIN articles a ON a.id = d.source_article_id WHERE d.conversation_id = $1 AND d.status = 'waiting' ORDER BY d.id DESC`, [id])).rows;
    const cust = c.customer_id ? (await q.query(`SELECT opt_out_email, opt_out_text FROM customers WHERE id = $1`, [c.customer_id])).rows[0] : null;
    const { runsFor } = await import("./actions");
    const actions = await runsFor(q, id);
    const { targetsForTicket } = await import("./targets");
    return { conversation: c, messages, drafts, actions, targets: await targetsForTicket(q, id, new Date()), optedOut: !!cust && ((c.channel === "email" && cust.opt_out_email) || (c.channel === "text" && cust.opt_out_text)) };
  });
}

function addressOf(c: Row): string {
  if (c.channel === "email") return c.visitor_email ?? "";
  if (c.channel === "web") return c.visitor_key;
  // A messaging channel: the conversation's key is the customer's address on it (a phone number, or a handle).
  return channelByName(c.channel)?.addressKind === "phone" ? c.visitor_phone ?? c.visitor_key : c.visitor_key;
}

/** The largest picture a messaging channel will carry. */
const MAX_PICTURE_BYTES = 1_000_000;

export type SendOptions = {
  sendAnyway?: boolean;
  /** Email only. Addresses to copy. Left out, a reply copies whoever the customer copied (reply all). An empty list copies nobody. */
  cc?: string[];
  /** Email only. Files to attach, as base64. */
  files?: Array<{ name: string; mime?: string; contentBase64: string }>;
  /** Send at this time instead of now. Until then it can be undone. */
  sendAt?: string;
};
export type SendResult = DoorResult & { conversationId?: number; collision?: { by: string }; scheduledFor?: string; draftId?: number };

/**
 * The yes. A person presses Send on a draft, with or without changing the words. The yes is written first, then the
 * door is asked to send exactly the words that were approved. With a delay (send later, or the account's undo
 * window) the approved draft waits as "scheduled" and can be taken back until its time.
 */
export async function approveAndSend(staff: Staff, draftId: number, editedBody?: string, options: SendOptions | boolean = {}): Promise<SendResult> {
  const opts: SendOptions = typeof options === "boolean" ? { sendAnyway: options } : options;
  const files: Array<{ filename: string; mime: string; bytes: Buffer }> = [];
  for (const f of opts.files ?? []) {
    const bytes = Buffer.from(String(f.contentBase64 ?? ""), "base64");
    const why = files.length >= MAX_ATTACHMENTS ? "there are too many files" : attachmentRefusal({ filename: f.name, size: bytes.length });
    if (why) return { sent: false, refused: `Nothing was sent: the file ${safeFilename(f.name)} cannot be attached because ${why}.` };
    files.push({ filename: safeFilename(f.name), mime: String(f.mime || "application/octet-stream").slice(0, 100), bytes });
  }
  let sendAt: Date | null = null;
  if (opts.sendAt) { sendAt = new Date(opts.sendAt); if (Number.isNaN(sendAt.getTime())) return { sent: false, refused: "Nothing was sent: that time could not be read." }; }

  const got = await withAccount(staff.accountId, async (q) => {
    const d = (await q.query(`SELECT * FROM drafts WHERE id = $1`, [draftId])).rows[0];
    if (!d) return { error: "There is no such draft." } as const;
    if (d.status !== "waiting") return { error: d.status === "sent" ? "This draft was already sent." : d.status === "scheduled" ? "This draft is already on its way. Undo it first to change it." : "This draft is no longer waiting.", already: d.status === "sent", conversationId: d.conversation_id as number } as const;
    const c = await conversationById(q, d.conversation_id);
    if (!c) return { error: "There is no such conversation." } as const;
    let body = (editedBody ?? d.body).trim();
    if (!body) return { error: "The message is empty." } as const;
    if (body !== d.body) await auditIn(q, staff.accountId, { kind: "person", userId: staff.userId }, "draft_edited", c.id, { draftId, from: redact(d.body).text, to: redact(body).text });
    if (opts.cc?.length && c.channel !== "email") return { error: "Nothing was sent: only an email can carry files or copies." } as const;
    if (files.length && c.channel !== "email") {
      // A messaging channel may carry a few small pictures, if its plug-in says so. Nothing else.
      const most = channelByName(c.channel)?.maxMedia ?? 0;
      if (!most) return { error: "Nothing was sent: only an email can carry files or copies." } as const;
      if (files.length > most) return { error: `Nothing was sent: a ${channelLabel(c.channel).toLowerCase()} message can carry at most ${most} pictures.` } as const;
      const bad = files.find((f) => !/^image\/(jpeg|png|gif)$/.test(f.mime) || f.bytes.length > MAX_PICTURE_BYTES);
      if (bad) return { error: `Nothing was sent: ${bad.filename} cannot go with this message. Only JPEG, PNG or GIF pictures under ${MAX_PICTURE_BYTES / 1_000_000} MB can.` } as const;
    }
    // An email reply ends with the sender's signature. It is added before the yes is written, so it is part of the approved words.
    if (c.channel === "email" && d.made_by !== "system") {
      const sig = await signatureIn(q, staff.userId, c.team_id);
      if (sig && !body.endsWith(sig)) body = `${body}\n\n${sig}`;
    }
    // Reply all: whoever the customer copied on their last mail is copied, unless the person chose otherwise.
    let cc: string[] = [];
    if (c.channel === "email") {
      if (opts.cc) cc = [...new Set(opts.cc.map((a) => String(a).trim().toLowerCase()).filter(Boolean))];
      else if (d.made_by !== "system") cc = ((await q.query<{ cc: string[] | null }>(`SELECT cc FROM messages WHERE conversation_id = $1 AND sender = 'customer' ORDER BY id DESC LIMIT 1`, [c.id])).rows[0]?.cc ?? []);
    }
    // A reply answers the newest customer message at the moment of the yes, and that stays part of its send-once key:
    // if the customer writes again while a try is under way, or after one that may have gone, the key is still the same.
    const inReplyTo = await lastCustomerMessageId(q, c.id);
    const keeps = d.approved_by != null || await triedBefore(q, sendKeyOf(staff.accountId, c.channel, addressOf(c), d.body, d.in_reply_to));
    await q.query(`UPDATE drafts SET body = $2, cc = $3, approved_by = $4, in_reply_to = $5 WHERE id = $1`, [draftId, body, cc.length ? cc : null, staff.userId, keeps ? d.in_reply_to : inReplyTo]);
    if (files.length) {
      await q.query(`DELETE FROM attachments WHERE draft_id = $1 AND message_id IS NULL`, [draftId]);
      for (const f of files) await q.query(`INSERT INTO attachments (account_id, conversation_id, draft_id, filename, mime, size, content) VALUES ($1,$2,$3,$4,$5,$6,$7)`, [staff.accountId, c.id, draftId, f.filename, f.mime, f.bytes.length, f.bytes]);
    }
    await auditIn(q, staff.accountId, { kind: "person", userId: staff.userId }, "yes_given", c.id, { draftId, madeBy: d.made_by, ...(files.length ? { files: files.length } : {}), ...(cc.length ? { cc } : {}) });
    // Two people answering the same customer message: the first to say yes holds the claim. The second is told who
    // is replying and nothing is sent, unless they say "send anyway" after seeing that.
    const claim = await q.query(`INSERT INTO reply_claims (account_id, conversation_id, in_reply_to, user_id, user_name) VALUES ($1,$2,$3,$4,$5)
      ON CONFLICT (conversation_id, in_reply_to) DO NOTHING RETURNING id`, [staff.accountId, c.id, inReplyTo ?? 0, staff.userId, staff.name]);
    if (!claim.rows.length && !opts.sendAnyway) {
      const held = (await q.query<{ user_id: number; user_name: string }>(`SELECT user_id, user_name FROM reply_claims WHERE conversation_id = $1 AND in_reply_to = $2`, [c.id, inReplyTo ?? 0])).rows[0];
      if (held && held.user_id !== staff.userId) {
        await q.query(`UPDATE drafts SET approved_by = NULL WHERE id = $1`, [draftId]);
        await auditIn(q, staff.accountId, { kind: "person", userId: staff.userId }, "reply_collision", c.id, { draftId, heldBy: held.user_id });
        return { error: `Nothing was sent: ${held.user_name} is already replying to this message. Read their reply first, then send again if yours is still needed.`, collision: { by: held.user_name }, conversationId: c.id as number } as const;
      }
    }
    // Later, or after the account's undo window: the approved draft waits. Nothing has left yet.
    const undo = Number((await q.query<{ undo_seconds: number }>(`SELECT undo_seconds FROM account_settings LIMIT 1`)).rows[0]?.undo_seconds ?? 0);
    const due = sendAt ?? (undo > 0 && c.channel !== "web" ? new Date(Date.now() + undo * 1000) : null);
    if (due && due.getTime() > Date.now()) {
      await q.query(`UPDATE drafts SET status = 'scheduled', send_at = $2 WHERE id = $1`, [draftId, due]);
      await auditIn(q, staff.accountId, { kind: "person", userId: staff.userId }, "send_scheduled", c.id, { draftId, at: due.toISOString() });
      return { scheduled: due.toISOString(), conversationId: c.id as number } as const;
    }
    return { conversationId: c.id as number, inReplyTo, claimed: claim.rows.length > 0 } as const;
  });
  if ("error" in got) return { sent: false, refused: got.error, already: "already" in got ? got.already : undefined, conversationId: "conversationId" in got ? got.conversationId : undefined, collision: "collision" in got ? got.collision : undefined };
  if ("scheduled" in got) return { sent: false, scheduledFor: got.scheduled, conversationId: got.conversationId, draftId };
  const res = await deliver({ id: staff.accountId, name: staff.accountName, text_line: staff.textLine }, draftId);
  // A reply that did not go gives the claim back, so a colleague is not blocked by a failed send.
  if (!res.sent && !res.already && got.claimed) await withAccount(staff.accountId, (q) => q.query(`DELETE FROM reply_claims WHERE conversation_id = $1 AND in_reply_to = $2 AND user_id = $3`, [got.conversationId, got.inReplyTo ?? 0, staff.userId]));
  return { ...res, conversationId: got.conversationId, draftId };
}

/** Hand an approved draft to the door, then write the result into the thread. Used at once, and for scheduled sends. */
async function deliver(account: { id: number; name: string; text_line?: string | null }, draftId: number): Promise<DoorResult> {
  const ctx = await withAccount(account.id, async (q) => {
    const d = (await q.query(`SELECT * FROM drafts WHERE id = $1`, [draftId])).rows[0];
    if (!d || d.approved_by == null || (d.status !== "waiting" && d.status !== "scheduled")) return null;
    const c = await conversationById(q, d.conversation_id);
    return c ? { d, c } : null;
  });
  if (!ctx) return { sent: false, refused: "Nothing was sent: this draft has no yes on record, or is no longer waiting." };
  const { d, c } = ctx;
  const userId = d.approved_by as number;
  // The line a reply is sent from: the account's own address on that channel.
  const fromLine = c.channel === "email" || c.channel === "web" ? null : await lineFor(account.id, c.channel);
  const res = await sendToCustomer({
    account: { ...account, text_line: fromLine ?? account.text_line }, approval: { by: "pressed", userId, draftId },
    channel: c.channel, to: addressOf(c), body: d.body, conversationId: c.id, inReplyTo: d.in_reply_to,
    subject: c.channel === "email" ? replySubject(c.subject, account.name) : undefined,
    ...(d.cc?.length ? { cc: d.cc as string[] } : {}),
  });
  // Sent now, or on record as sent by a try that stopped before it could write the thread.
  if (res.sent || res.went) {
    const written = await withAccount(account.id, async (q) => {
      // One request at a time writes the message into the thread, and only the first does.
      await q.query(`SELECT id FROM conversations WHERE id = $1 FOR UPDATE`, [c.id]);
      const twin = ((!res.sent || c.channel === "web") && (await q.query(`SELECT 1 FROM drafts WHERE conversation_id = $1 AND id <> $2 AND status = 'sent' AND in_reply_to IS NOT DISTINCT FROM $3 AND lower(regexp_replace(trim(body), '\\s+', ' ', 'g')) = lower(regexp_replace(trim($4), '\\s+', ' ', 'g'))`, [c.id, draftId, d.in_reply_to, d.body])).rows.length > 0)
        // Or a second request saw this send on record and wrote it into the thread first.
        || !!res.id && (await q.query(`SELECT 1 FROM messages WHERE conversation_id = $1 AND sender = 'person' AND provider_id = $2 AND body = ANY($3::text[])`, [c.id, res.id, [d.body, redact(d.body).text]])).rows.length > 0;
      const done = await q.query(`UPDATE drafts SET status = $2, settled_at = now() WHERE id = $1 AND status = ANY($3::text[]) RETURNING id`, [draftId, twin ? "superseded" : "sent",
        // The customer may have written again while it was going, which puts a newer draft in its place. It still went.
        res.sent ? ["waiting", "scheduled", "superseded"] : ["waiting", "scheduled"]]);
      if (!done.rows.length || twin) return false;
      const mid = await addMessage(q, c, "person", d.body);
      if (mid != null) {
        // The carrier's own id for the message, so its later delivery reports find it.
        if (c.channel !== "web") await q.query(`UPDATE messages SET provider_id = $2, delivery = 'sent', delivery_at = now() WHERE id = $1`, [mid, res.id ?? null]);
        await q.query(`UPDATE attachments SET message_id = $2 WHERE draft_id = $1`, [draftId, mid]);
        if (d.cc?.length) await q.query(`UPDATE messages SET cc = $2 WHERE id = $1`, [mid, (d.cc as string[]).filter((a) => !(res.droppedCopies ?? []).includes(a))]);
      }
      if (d.made_by === "system") {
        // The satisfaction question: the ticket stays solved, and the asking is recorded.
        await q.query(`UPDATE conversations SET csat_asked_at = now(), status = 'solved' WHERE id = $1`, [c.id]);
        await auditIn(q, account.id, { kind: "person", userId }, "satisfaction_asked", c.id, { draftId });
        return true;
      }
      // A message that came after the one this reply answers is still unanswered: the ticket and its draft stay open.
      if (await lastCustomerMessageId(q, c.id) !== d.in_reply_to) return true;
      await q.query(`UPDATE conversations SET needs_person = false, status = 'waiting_customer' WHERE id = $1`, [c.id]);
      await q.query(`UPDATE drafts SET status = 'superseded', settled_at = now() WHERE conversation_id = $1 AND status = 'waiting'`, [c.id]);
      return true;
    });
    if (written) emitLater(account.id, "reply.sent", { ticket: c.id, channel: c.channel, by: userId, body: d.body });
  }
  return res;
}

/** Send every scheduled draft whose time has come. A send the door refuses goes back to waiting, and staff are told. */
export async function sendDue(account: { id: number; name: string; text_line?: string | null }, now: Date): Promise<{ sent: number[]; refused: number[] }> {
  const due = (await withAccount(account.id, (q) => q.query<{ id: number; conversation_id: number }>(`SELECT id, conversation_id FROM drafts WHERE status = 'scheduled' AND send_at <= $1 ORDER BY send_at, id`, [now]))).rows;
  const out = { sent: [] as number[], refused: [] as number[] };
  for (const d of due) {
    const res = await deliver(account, d.id);
    if (res.sent || res.already) { out.sent.push(d.id); continue; }
    out.refused.push(d.id);
    await withAccount(account.id, async (q) => {
      await q.query(`UPDATE drafts SET status = 'waiting', approved_by = NULL, send_at = NULL WHERE id = $1 AND status = 'scheduled'`, [d.id]);
      await q.query(`INSERT INTO alerts (account_id, kind, body, conversation_id) VALUES ($1,'scheduled_not_sent',$2,$3)`, [account.id, `A scheduled reply was not sent. ${res.refused ?? ""}`.slice(0, 300), d.conversation_id]);
      await q.query(`UPDATE conversations SET needs_person = true WHERE id = $1`, [d.conversation_id]);
    });
  }
  return out;
}

/** Take back a reply that has not gone yet. It becomes an ordinary draft again, with no yes on it. */
export async function undoSend(staff: Staff, draftId: number): Promise<{ ok: boolean; why?: string }> {
  return withAccount(staff.accountId, async (q) => {
    const d = (await q.query(`UPDATE drafts SET status = 'waiting', approved_by = NULL, send_at = NULL WHERE id = $1 AND status = 'scheduled' RETURNING conversation_id, in_reply_to`, [draftId])).rows[0];
    if (!d) return { ok: false, why: "That reply has already gone, or was never scheduled." };
    await q.query(`DELETE FROM reply_claims WHERE conversation_id = $1 AND user_id = $2`, [d.conversation_id, staff.userId]);
    await auditIn(q, staff.accountId, { kind: "person", userId: staff.userId }, "send_undone", d.conversation_id, { draftId });
    return { ok: true };
  });
}

/** The signature for a reply: the person's own, or else their ticket's team's. */
export async function signatureIn(q: Q, userId: number, teamId: number | null): Promise<string | null> {
  const mine = (await q.query<{ body: string }>(`SELECT body FROM signatures WHERE owner_kind = 'person' AND owner_id = $1`, [userId])).rows[0]?.body;
  if (mine) return mine;
  return teamId ? (await q.query<{ body: string }>(`SELECT body FROM signatures WHERE owner_kind = 'team' AND owner_id = $1`, [teamId])).rows[0]?.body ?? null : null;
}

export async function saveSignature(staff: Staff, kind: "person" | "team", ownerId: number, body: string): Promise<{ ok: boolean; why?: string }> {
  const text = String(body ?? "").replace(/\r\n/g, "\n").trim().slice(0, 1000);
  if (kind === "person" && ownerId !== staff.userId) return { ok: false, why: "You can only set your own signature." };
  return withAccount(staff.accountId, async (q) => {
    if (kind === "team" && !(await q.query(`SELECT 1 FROM teams WHERE id = $1`, [ownerId])).rows.length) return { ok: false, why: "There is no such team." };
    if (!text) await q.query(`DELETE FROM signatures WHERE owner_kind = $1 AND owner_id = $2`, [kind, ownerId]);
    else await q.query(`INSERT INTO signatures (account_id, owner_kind, owner_id, body) VALUES ($1,$2,$3,$4) ON CONFLICT (account_id, owner_kind, owner_id) DO UPDATE SET body = excluded.body`, [staff.accountId, kind, ownerId, text]);
    await auditIn(q, staff.accountId, { kind: "person", userId: staff.userId }, "signature_saved", null, { kind, ownerId });
    return { ok: true };
  });
}

/** A person writes their own reply. It becomes a draft by a person and goes through the same yes and the same door. */
export async function replyAsPerson(staff: Staff, conversationId: number, body: string, options: SendOptions | boolean = {}): Promise<SendResult> {
  const text = String(body ?? "").trim();
  if (!text) return { sent: false, refused: "The message is empty." };
  const draftId = await withAccount(staff.accountId, async (q) => {
    const c = await conversationById(q, conversationId);
    if (!c) return null;
    const inReplyTo = await lastCustomerMessageId(q, conversationId);
    // Pressing Send twice on the same words reuses the same draft, so the ledger sees one message. The words are
    // compared with and without the signature the first press added.
    const sig = c.channel === "email" ? await signatureIn(q, staff.userId, c.team_id) : null;
    const same = (await q.query<{ id: number }>(`SELECT id FROM drafts WHERE conversation_id = $1 AND made_by = 'person' AND body = ANY($2::text[]) AND in_reply_to IS NOT DISTINCT FROM $3 ORDER BY id DESC LIMIT 1`, [conversationId, sig ? [text, `${text}\n\n${sig}`] : [text], inReplyTo])).rows[0];
    if (same) return same.id;
    return (await q.query<{ id: number }>(`INSERT INTO drafts (account_id, conversation_id, in_reply_to, body, made_by) VALUES ($1,$2,$3,$4,'person') RETURNING id`, [staff.accountId, conversationId, inReplyTo, text])).rows[0].id;
  });
  if (draftId == null) return { sent: false, refused: "There is no such conversation." };
  return approveAndSend(staff, draftId, undefined, options);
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
    await auditIn(q, staff.accountId, { kind: "person", userId: staff.userId }, take ? "taken_over" : "handed_back", conversationId, { from: take ? "ai" : "person", to: take ? "person" : "ai" });
    return true;
  });
}

