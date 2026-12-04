/**
 * Everything that comes in from a customer: website chat, the enquiry form, email and text.
 * Each address checks who is calling before it reads anything, files the message in the right account's conversation,
 * alerts staff, and (for email, text and the form) asks for a draft. Nothing here sends anything to a customer.
 *
 * Carried over from the parent engine: visitor chat, email inbox, inbound text and site enquiry files.
 */
import crypto from "node:crypto";
import type { Express, Request, Response } from "express";
import { ENV } from "./env";
import { sys, withAccount, type Q, type Row } from "./db";
import { audit, auditIn } from "./audit";
import { raiseAlert } from "./alerts";
import { answerFrom, makeDraft } from "./answerer";
import { applyReading, readMessage, type Reading } from "./reader";
import { addMessage, conversationFor, isVisitorKey, messagesOf, noteContact, promptTail, whoOf } from "./conversations";
import { accountOf, bareAddress, bodySignatureOk, displayName, htmlToText, senderKey, whyNotAnswered } from "./emailAddress";
import { publicArticles, searchIn } from "./knowledge";
import { isStopWord, recordOptOut } from "./optOuts";
import { phoneKey } from "./phone";
import { phrasesIn, rulesOf } from "./rules";
import { route } from "./routing";
import { attachmentRefusal, MAX_ATTACHMENTS, messageIds, normalSubject, safeFilename, sanitizeHtml, trimQuoted } from "./emailParse";
import { closedLine, recordHandoff, type HandoffReason } from "./handoff";
import { settingsOf } from "./settings";
import { suggestFor } from "./suggest";
import { ratingIn, recordRating } from "./satisfaction";
import { bounceIn, recordBounce, sendAcknowledgement, sendStopConfirmation, takeEmailEvent, unsubscribe } from "./emailEvents";
import { consentByWriting, isStartWord, optBackIn, recordConsent, revokeConsent } from "./texting";
import { channelByName, textChannel, type ChannelPlugin, type InboundMessage, type Media, type ProviderRequest, type StatusUpdate } from "./channels";
import { readToken } from "./secrets";
import { emitLater } from "./events";
import { liftSuppression, redact } from "./privacy";
import { CHAT_TEXT, chatLang } from "./chatText";
import { checkIdentityToken, type Identity } from "./chatIdentity";
import { inLanguage } from "./language";
import { confirms } from "./analytics";
import { proposeLookup } from "./actions";
import { recordGap } from "./reviews";
import { LIMITS, makeLimiter } from "./rateLimit";

export const CHAT_MAX_CHARS = 800;
export const PERSON_WILL_REPLY = "Thanks. A person on the team will reply here.";
export const ASKED_FOR_PERSON = "I have asked a person on the team to reply here.";
export const PERSON_FOR_TOPIC = "A person on the team will reply to this here.";
export const GLAD = "Glad that helped. If anything else comes up, just ask here.";
export const SORRY_PERSON = "I am sorry about this. I have asked a person on the team to reply here.";

/** A caller reached a limit: the business sees it in the desk. The caller's address is not kept. */
const warnLimit = (what: string) => (accountId: number): void => {
  if (accountId <= 0) return;
  void withAccount(accountId, (q) => q.query(`INSERT INTO alerts (account_id, kind, body) VALUES ($1,'limit_reached',$2)`, [accountId, `A visitor reached the limit on ${what} and was asked to wait. To change it, set the limit in the server's settings.`]))
    .catch((e) => console.error("[limit warning]", (e as Error)?.message));
};
export const limiters = { chat: makeLimiter(() => LIMITS.chat, warnLimit("website chat messages")), enquiry: makeLimiter(() => LIMITS.enquiry, warnLimit("enquiries")), inbound: makeLimiter(LIMITS.inbound), chatRead: makeLimiter(LIMITS.chatRead) };

export type Account = { id: number; name: string; chat_key: string; text_line: string | null; web_chat_mode: string };

/** Lookups made before an account is known. Each returns one account or nothing. */
export async function accountByChatKey(key: unknown): Promise<Account | null> {
  if (typeof key !== "string" || !/^[A-Za-z0-9_-]{8,64}$/.test(key)) return null;
  return (await sys((q) => q.query<Account>(`SELECT id, name, chat_key, text_line, web_chat_mode FROM accounts WHERE chat_key = $1`, [key]))).rows[0] ?? null;
}
export async function accountByTextLine(line: string): Promise<Account | null> {
  const k = phoneKey(line);
  if (!k) return null;
  return (await sys((q) => q.query<Account>(`SELECT id, name, chat_key, text_line, web_chat_mode FROM accounts WHERE text_line = $1`, [k]))).rows[0] ?? null;
}
export async function accountById(id: number): Promise<Account | null> {
  return (await sys((q) => q.query<Account>(`SELECT id, name, chat_key, text_line, web_chat_mode FROM accounts WHERE id = $1`, [id]))).rows[0] ?? null;
}

const ipOf = (req: Request): string => req.ip || req.socket?.remoteAddress || "unknown";
const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;

/** One visitor message on the website chat. Returns what the page should show. */
export async function takeChatMessage(account: Account, visitorKey: string, written: string, contact: { name?: string; email?: string } = {}, now: Date = new Date()): Promise<{ reply: string; by: "ai" | "system"; needsPerson: boolean; conversationId: number; source?: { articleId: number; title: string } }> {
  // Card and ID numbers are taken out here, once, so nothing after this line holds one: not an alert, a subject, the
  // audit trail, a webhook or the model. addMessage gets the words as written, so it can note what was taken out.
  const message = redact(written).text;
  const filed = await withAccount(account.id, async (q) => {
    const { conversation, started } = await conversationFor(q, account.id, "web", visitorKey);
    const mid = await addMessage(q, conversation, "customer", written);
    const email = contact.email || EMAIL_RE.exec(message)?.[0];
    if (email || contact.name) await noteContact(q, account.id, conversation.id, { name: contact.name, email });
    await auditIn(q, account.id, { kind: "customer" }, "message_in", conversation.id, { channel: "web" });
    if (!conversation.junk) await raiseAlert(q, account.id, started ? "new_conversation" : "new_message", `Website chat: ${message.slice(0, 120)}`, conversation.id);
    const rows = await messagesOf(q, conversation.id);
    return { conversation, mid, rows, passages: await searchIn(q, message) };
  });
  const c = filed.conversation;
  const say = async (sender: "ai" | "system", text: string, patch: { needsPerson?: boolean; pause?: boolean }, action: "ai_answered" | "ai_did_not_know" | "status_changed" | "thanked", src?: { articleId: number; passage: string }) =>
    withAccount(account.id, async (q) => {
      await addMessage(q, c as { id: number; account_id: number }, sender, text, src ? { articleId: src.articleId, passage: src.passage } : {});
      if (patch.needsPerson || patch.pause) {
        await q.query(`UPDATE conversations SET needs_person = needs_person OR $2, ai_paused = ai_paused OR $3 WHERE id = $1`, [c.id, !!patch.needsPerson, !!patch.pause]);
        await raiseAlert(q, account.id, "needs_person", `${whoOf(c)} is waiting for a person on the website chat.`, c.id);
      }
      await auditIn(q, account.id, sender === "ai" ? { kind: "model" } : { kind: "system" }, action, c.id, src ? { articleId: src.articleId } : {});
    });

  // The language the visitor is writing in, when it can be told: the chat's own fixed lines are said in it.
  let lang = (await withAccount(account.id, (q) => q.query<{ language: string | null }>(`SELECT language FROM conversations WHERE id = $1`, [c.id]))).rows[0]?.language ?? null;
  // A person has taken this chat, or the visitor asked for one: the AI stays quiet.
  if (c.taken_over_by != null || c.ai_paused) {
    await withAccount(account.id, (q) => route(q, account.id, c.id, filed.mid, null));
    return { reply: "", by: "system", needsPerson: true, conversationId: c.id };
  }
  const reading = await readMessage(account.id, message, c.id);
  await withAccount(account.id, (q) => route(q, account.id, c.id, filed.mid, reading.read ? reading.about : null));
  await applyReading(account.id, c.id, reading);
  if (reading.read) lang = reading.language ?? lang;

  // Every way out to a person goes through here: the visitor is told, with the next opening time if the desk is
  // closed, and the ticket gets the reason, a summary and the facts gathered.
  const handOver = async (sender: "ai" | "system", line: string, reason: HandoffReason, pause: boolean, action: "ai_did_not_know" | "status_changed") => {
    const schedule = await settingsOf(account.id);
    const text = `${inLanguage(line, lang)}${closedLine(schedule, now)}`;
    await say(sender, text, { needsPerson: true, pause }, action);
    await withAccount(account.id, (q) => recordHandoff(q, account.id, c, reason, message, filed.passages.map((p) => p.title), now));
    await suggestFor(account, c.id, message, reading).catch((e) => console.error("[suggest]", (e as Error)?.message));
    return { reply: text, by: sender, needsPerson: true, conversationId: c.id as number };
  };

  // A closing thank-you is not a question. It gets a fixed line, not a search, a "do not know" or a hand-off.
  // Nothing could read the message: a person takes it, and the AI neither answers nor drafts.
  if (!reading.read) return handOver("system", PERSON_WILL_REPLY, "unread", false, "status_changed");
  if (reading.thanks && filed.rows.some((r) => r.sender === "ai" || r.sender === "person")) {
    await say("system", inLanguage(GLAD, lang), {}, "thanked");
    return { reply: inLanguage(GLAD, lang), by: "system", needsPerson: !!c.needs_person, conversationId: c.id };
  }
  // Topics the account has said always go to a person: the AI does not try.
  if (reading.topics.length) return handOver("system", PERSON_FOR_TOPIC, "topic", false, "status_changed");
  if (reading.wantsPerson) return handOver("system", ASKED_FOR_PERSON, "asked_for_person", true, "status_changed");
  // An upset customer gets a person, not an article.
  if (reading.upset) return handOver("system", SORRY_PERSON, "upset", true, "status_changed");
  // The account chose to approve every chat answer: the visitor is told a person will reply, and a draft waits.
  if (account.web_chat_mode === "draft") {
    const out = await handOver("system", PERSON_WILL_REPLY, "approval_mode", false, "status_changed");
    await makeDraft(account, c.id, reading);
    return out;
  }
  // The model failed or timed out: the visitor is told a person will reply, never shown an error.
  let found: Awaited<ReturnType<typeof answerFrom>>;
  try { found = await answerFrom(account, "chat", message, promptTail(filed.rows as Row[] as Array<{ sender: string; body: string }>), filed.passages, null, c.id); }
  catch (e) {
    console.error(`[chat] account ${account.id}: no answer from the model, handed to a person: ${(e as Error)?.message ?? e}`);
    await withAccount(account.id, (q) => auditIn(q, account.id, { kind: "system" }, "ai_answer_refused", c.id, { why: "the model failed or timed out" }));
    return handOver("system", PERSON_WILL_REPLY, "answer_refused", false, "status_changed");
  }
  if (found.refused) await withAccount(account.id, (q) => auditIn(q, account.id, { kind: "system" }, "ai_answer_refused", c.id, { why: found.refused, sentences: found.unsupported }));
  if (!found.answer.knew || !found.source) {
    const out = await handOver("ai", found.answer.text, found.refused ? "answer_refused" : "did_not_know", false, "ai_did_not_know");
    await withAccount(account.id, (q) => recordGap(q, account.id, c.id, message));
    return out;
  }
  await say("ai", found.answer.text, {}, "ai_answered", { articleId: found.source.articleId, passage: found.source.passage });
  return { reply: found.answer.text, by: "ai", needsPerson: false, conversationId: c.id, source: { articleId: found.source.articleId, title: found.source.title } };
}

export type InboundAttachment = { filename?: string | null; mime?: string | null; content: Buffer | string };
export type InboundEmail = {
  to: string | string[]; from: string; cc?: string | string[]; subject?: string; text?: string; html?: string;
  messageId?: string; inReplyTo?: string | string[]; references?: string | string[]; headers?: Record<string, unknown>;
  /** Files sent with the mail. `content` is bytes, or base64 text when the mail arrives as JSON. */
  attachments?: InboundAttachment[];
};

/** More than this many mails from one sender in ten minutes looks like two machines answering each other. */
export const LOOP_MAILS = 5;
const THREAD_DAYS = 30;

/**
 * Which conversation a mail belongs to. First by the mail's own thread headers (it answers a mail we know). Then by
 * the same sender and the same subject, while that ticket is not closed and not stale. A mail with no subject, and
 * a request to unsubscribe, join the sender's latest ticket. Anything else starts a new ticket.
 */
async function threadFor(q: Q, accountId: number, from: string, mail: InboundEmail, joinLatest: boolean): Promise<{ conversation: Row; started: boolean }> {
  const refs = [...messageIds(mail.inReplyTo), ...messageIds(mail.references)];
  if (refs.length) {
    const known = (await q.query(`SELECT c.* FROM email_ids e JOIN conversations c ON c.id = e.conversation_id WHERE e.message_id = ANY($1::text[]) ORDER BY e.id DESC LIMIT 1`, [refs])).rows[0];
    if (known) return { conversation: known, started: false };
  }
  const theirs = (await q.query(`SELECT * FROM conversations WHERE channel = 'email' AND visitor_email = $1 ORDER BY last_message_at DESC, id DESC`, [from])).rows;
  const subject = normalSubject(mail.subject);
  if (!subject || joinLatest) {
    const latest = theirs.find((c) => c.status !== "closed") ?? theirs[0];
    if (latest) return { conversation: latest, started: false };
  } else {
    const fresh = Date.now() - THREAD_DAYS * 86400_000;
    const same = theirs.find((c) => c.status !== "closed" && new Date(c.last_message_at).getTime() > fresh && normalSubject(c.subject) === subject);
    if (same) return { conversation: same, started: false };
  }
  // The sender's first ticket keeps the plain sender key (the enquiry form uses it too); later ones add a short mark.
  const base = senderKey(from);
  const key = theirs.some((c) => c.visitor_key === base) || (await q.query(`SELECT 1 FROM conversations WHERE channel = 'email' AND visitor_key = $1`, [base])).rows.length
    ? `${base.slice(0, 43)}-${crypto.randomBytes(6).toString("hex")}` : base;
  return conversationFor(q, accountId, "email", key);
}

/** One mail to an account: from the signed forwarding address, or fetched from a connected mailbox. */
export async function takeEmailFor(account: Account, mail: InboundEmail): Promise<{ status: number; why?: string; conversationId?: number; drafted?: boolean; optedOut?: boolean; refusedFiles?: string[] }> {
  const from = bareAddress(mail.from);
  if (!from.includes("@")) return { status: 400, why: "no sender" };
  const full = (mail.text?.trim() || htmlToText(mail.html ?? "")).slice(0, 100_000);
  if (!full) return { status: 400, why: "empty mail" };
  // A delivery failure report is not a customer writing: it marks the address and is filed nowhere else.
  const bounce = bounceIn({ from: mail.from, subject: mail.subject, text: full });
  if (bounce) {
    await withAccount(account.id, (q) => recordBounce(q, account.id, bounce.email, bounce.reason, null));
    return { status: 200, why: `a bounce for ${bounce.email}`, drafted: false };
  }
  // Taken out here, once, as in takeChatMessage.
  const written = trimQuoted(full).visible.slice(0, 20_000), body = redact(written).text;
  if (mail.subject) mail = { ...mail, subject: redact(mail.subject).text };
  const htmlSafe = mail.html ? sanitizeHtml(mail.html).slice(0, 300_000) : null;
  const quietHeader = whyNotAnswered({ from: mail.from, headers: mail.headers });
  // An exact keyword needs no reading. Anything else that is a person writing is read by the model.
  // In a subject only "unsubscribe" counts: a subject of "Cancel" is usually about an order.
  const keyword = isStopWord(body) || /^\s*unsubscribe\s*$/i.test(mail.subject ?? "");
  const reading: Reading | null = quietHeader || keyword ? null : await readMessage(account.id, body, null, mail.subject);
  const wantsOut = !quietHeader && (keyword || (reading?.read === true && reading.stop));
  const ownId = messageIds(mail.messageId)[0] ?? null;
  const cc = (Array.isArray(mail.cc) ? mail.cc : String(mail.cc ?? "").split(",")).map((a) => bareAddress(a)).filter((a) => a.includes("@") && a !== from).slice(0, 20);
  // Files: each is checked. A refused file is named on the message; it is never stored.
  const files: Array<{ filename: string; mime: string; bytes: Buffer }> = [], refusedFiles: string[] = [];
  for (const a of (mail.attachments ?? [])) {
    const bytes = Buffer.isBuffer(a.content) ? a.content : Buffer.from(String(a.content ?? ""), "base64");
    const why = files.length >= MAX_ATTACHMENTS ? "there are too many files on this mail" : attachmentRefusal({ filename: a.filename, size: bytes.length });
    if (why) refusedFiles.push(`${safeFilename(a.filename ?? "file")} (${why})`);
    else files.push({ filename: safeFilename(a.filename!), mime: String(a.mime || "application/octet-stream").slice(0, 100), bytes });
  }

  const filed = await withAccount(account.id, async (q) => {
    const seenKey = ownId ?? (mail.messageId ? `raw:${mail.messageId}` : null);
    if (seenKey) {
      const first = await q.query(`INSERT INTO inbound_seen (account_id, provider_key) VALUES ($1,$2) ON CONFLICT DO NOTHING RETURNING id`, [account.id, `email:${seenKey}`]);
      if (!first.rows.length) return { repeat: true as const };
    }
    // Our own mail coming back to us is a loop whatever its headers say.
    const ours = ownId ? (await q.query(`SELECT 1 FROM email_ids WHERE message_id = $1 AND direction = 'out'`, [ownId])).rows.length > 0 : false;
    const { conversation, started } = await threadFor(q, account.id, from, mail, wantsOut);
    const recent = (await q.query<{ n: number }>(`SELECT count(*)::int AS n FROM messages WHERE conversation_id = $1 AND sender = 'customer' AND created_at > now() - interval '10 minutes'`, [conversation.id])).rows[0].n;
    const quiet = quietHeader ?? (ours ? "our own mail came back (a mail loop)" : recent >= LOOP_MAILS ? "many mails in a few minutes from this sender (a possible mail loop)" : null);
    if (mail.subject && !conversation.subject) await q.query(`UPDATE conversations SET subject = $2 WHERE id = $1`, [conversation.id, mail.subject.slice(0, 300)]);
    await noteContact(q, account.id, conversation.id, { name: displayName(mail.from), email: from });
    const rating = !quiet && conversation.csat_asked_at && conversation.csat == null ? ratingIn(body) : null;
    const notes = [quiet ? `No draft: ${quiet}.` : null, rating ? "A satisfaction rating. The ticket stays solved." : null, refusedFiles.length ? `Not kept: ${refusedFiles.join("; ")}.` : null].filter(Boolean).join(" ");
    const mid = await addMessage(q, conversation, "customer", written, { note: notes || null });
    if (mid != null) {
      await q.query(`UPDATE messages SET full_body = $2, html_safe = $3, cc = $4, email_message_id = $5 WHERE id = $1`, [mid, full === written ? null : redact(full).text, htmlSafe ? redact(htmlSafe).text : null, cc.length ? cc : null, ownId]);
      if (ownId) await q.query(`INSERT INTO email_ids (account_id, conversation_id, message_id, direction) VALUES ($1,$2,$3,'in') ON CONFLICT DO NOTHING`, [account.id, conversation.id, ownId]);
      for (const f of files) await q.query(`INSERT INTO attachments (account_id, conversation_id, message_id, filename, mime, size, content) VALUES ($1,$2,$3,$4,$5,$6,$7)`, [account.id, conversation.id, mid, f.filename, f.mime, f.bytes.length, f.bytes]);
    }
    await auditIn(q, account.id, { kind: "customer" }, "message_in", conversation.id, { channel: "email", quiet: quiet ?? undefined, files: files.length || undefined });
    if (refusedFiles.length) await auditIn(q, account.id, { kind: "system" }, "attachment_refused", conversation.id, { files: refusedFiles });
    if (rating) { await recordRating(q, account.id, conversation.id, rating); return { repeat: false as const, conversationId: conversation.id as number, junk: false, rated: true, quiet }; }
    if (!quiet && !wantsOut) await route(q, account.id, conversation.id, mid, reading?.read ? reading.about : null);
    if (wantsOut) {
      await recordOptOut(q, account.id, "email", from, conversation.id, body);
      await addMessage(q, conversation, "system", "This person asked not to be emailed. Nothing more will be sent to this address.");
    } else if (!quiet) {
      if (!conversation.junk) await raiseAlert(q, account.id, started ? "new_conversation" : "new_message", `Email from ${from}: ${(mail.subject || body).slice(0, 120)}`, conversation.id);
    }
    return { repeat: false as const, conversationId: conversation.id as number, junk: !!conversation.junk, rated: false, quiet, started };
  });
  if (filed.repeat) return { status: 200, why: "already received" };
  const extra = refusedFiles.length ? { refusedFiles } : {};
  if (wantsOut) return { status: 200, conversationId: filed.conversationId, optedOut: true, ...extra };
  if (filed.quiet) return { status: 200, conversationId: filed.conversationId, drafted: false, why: filed.quiet, ...extra };
  if (filed.junk) return { status: 200, conversationId: filed.conversationId, drafted: false, why: "marked as junk", ...extra };
  if (filed.rated) return { status: 200, conversationId: filed.conversationId, drafted: false, why: "a satisfaction rating", ...extra };
  // The acknowledgement goes only for a new ticket, and only if a person has approved its exact words (a standing yes).
  if (reading) await applyReading(account.id, filed.conversationId, reading);
  afterMessage(account.id, filed.conversationId, "email", !!filed.started, `${mail.subject ?? ""} ${body}`, from, reading);
  if (filed.started) await sendAcknowledgement(account, filed.conversationId).catch((e) => console.error("[ack]", (e as Error)?.message));
  await suggestFor(account, filed.conversationId, `${mail.subject ?? ""} ${body}`, reading ?? undefined).catch((e) => console.error("[suggest]", (e as Error)?.message));
  const draftId = await makeDraft(account, filed.conversationId, reading ?? undefined);
  return { status: 200, conversationId: filed.conversationId, drafted: draftId != null, ...extra };
}

/** One mail forwarded to an account's signed address. */
export async function takeEmail(mail: InboundEmail): Promise<Awaited<ReturnType<typeof takeEmailFor>>> {
  const tos = Array.isArray(mail.to) ? mail.to : [mail.to];
  const accountId = accountOf(tos);
  if (!accountId) return { status: 404, why: "no account has that address" };
  const account = await accountById(accountId);
  if (!account) return { status: 404, why: "no account has that address" };
  return takeEmailFor(account, mail);
}

export { textSignature, textSignatureOk } from "./channels";

/** After a customer message is filed: tell the account's webhooks, and propose an order lookup if they named an order. Neither sends anything to the customer. */
function afterMessage(accountId: number, conversationId: number, channel: string, started: boolean, text: string, from: string, reading: Reading | null): void {
  if (started) emitLater(accountId, "ticket.created", { ticket: conversationId, channel, from });
  emitLater(accountId, "message.received", { ticket: conversationId, channel, from, body: text.slice(0, 4000) });
  void proposeLookup(accountId, conversationId, reading?.read ? reading.order : null).catch((e) => console.error("[propose]", (e as Error)?.message));
}

/** Which account owns an address on a channel. The text line lives on the account; other channels have their own lines. */
export async function accountByChannelLine(channel: string, line: string): Promise<Account | null> {
  if (channel === "text") return accountByTextLine(line);
  const k = phoneKey(line) || line.trim().toLowerCase();
  if (!k) return null;
  return (await sys((q) => q.query<Account>(`SELECT a.id, a.name, a.chat_key, a.text_line, a.web_chat_mode FROM channel_lines l JOIN accounts a ON a.id = l.account_id WHERE l.channel = $1 AND l.line = $2`, [channel, k]))).rows[0] ?? null;
}
/** The account's own address on a channel: what a reply is sent from. */
export async function lineFor(accountId: number, channel: string): Promise<string | null> {
  if (channel === "text") return (await sys((q) => q.query<{ text_line: string | null }>(`SELECT text_line FROM accounts WHERE id = $1`, [accountId]))).rows[0]?.text_line ?? null;
  return (await sys((q) => q.query<{ line: string }>(`SELECT line FROM channel_lines WHERE account_id = $1 AND channel = $2 ORDER BY id LIMIT 1`, [accountId, channel]))).rows[0]?.line ?? null;
}
export async function setChannelLine(accountId: number, channel: string, line: string): Promise<{ ok: boolean; why?: string }> {
  const plugin = channelByName(channel);
  if (!plugin || channel === "text") return { ok: false, why: "There is no such channel." };
  const k = plugin.addressKind === "phone" ? phoneKey(line) : line.trim().toLowerCase();
  if (!k) return { ok: false, why: "Give the line or handle this account uses on that channel." };
  try {
    await sys(async (q) => { await q.query(`DELETE FROM channel_lines WHERE account_id = $1 AND channel = $2`, [accountId, channel]); await q.query(`INSERT INTO channel_lines (account_id, channel, line) VALUES ($1,$2,$3)`, [accountId, channel, k]); });
    return { ok: true };
  } catch (e) { return /unique/i.test((e as Error).message) ? { ok: false, why: "Another account already uses that line." } : Promise.reject(e); }
}

/** Pictures a customer sent: only links to the provider's own hosts are kept, and only pictures. They are never fetched. */
function safeMedia(plugin: ChannelPlugin, media: Media[] | undefined): Media[] {
  return (media ?? []).filter((m) => { try { const u = new URL(m.url); return u.protocol === "https:" && (plugin.mediaHosts ?? []).includes(u.hostname) && /^image\//i.test(m.type); } catch { return false; } }).slice(0, 5);
}

/**
 * One inbound message on a messaging channel (text, or any channel plug-in), already checked by the plug-in.
 * The same steps for every channel: once only, the right account, opt-out and opt-in words, the record of agreement,
 * routing, an alert, and a draft. A plug-in cannot skip any of them.
 */
export async function takeChannelMessage(plugin: ChannelPlugin, msg: InboundMessage): Promise<{ claimed: boolean; conversationId?: number; optedOut?: boolean; drafted?: boolean }> {
  const channel = plugin.name;
  const account = await accountByChannelLine(channel, msg.line);
  if (!account) return { claimed: false };
  const from = plugin.addressKind === "phone" ? phoneKey(msg.from) : msg.from.trim().toLowerCase().slice(0, 200);
  if (!from || !msg.body.trim()) return { claimed: false };
  // Taken out here, once, as in takeChatMessage.
  const written = msg.body;
  msg = { ...msg, body: redact(written).text };
  const keyword = isStopWord(msg.body), wantsIn = !keyword && isStartWord(msg.body);
  const reading: Reading | null = keyword || wantsIn ? null : await readMessage(account.id, msg.body);
  const wantsOut = keyword || (reading?.read === true && reading.stop);
  const media = safeMedia(plugin, msg.media);
  const filed = await withAccount(account.id, async (q) => {
    if (msg.id) {
      const first = await q.query(`INSERT INTO inbound_seen (account_id, provider_key) VALUES ($1,$2) ON CONFLICT DO NOTHING RETURNING id`, [account.id, `${channel}:${msg.id}`]);
      if (!first.rows.length) return { repeat: true as const };
    }
    const { conversation, started } = await conversationFor(q, account.id, channel, from);
    await noteContact(q, account.id, conversation.id, plugin.addressKind === "phone" ? { phone: from, name: msg.name } : { name: msg.name });
    const rating = conversation.csat_asked_at && conversation.csat == null ? ratingIn(msg.body) : null;
    const dropped = (msg.media?.length ?? 0) - media.length;
    const notes = [rating ? "A satisfaction rating. The ticket stays solved." : null, dropped > 0 ? `${dropped} attachment${dropped === 1 ? " was" : "s were"} not kept (only pictures from the carrier are linked).` : null].filter(Boolean).join(" ");
    const mid = await addMessage(q, conversation, "customer", written.slice(0, 4000), { note: notes || null });
    if (mid != null && media.length) await q.query(`UPDATE messages SET media = $2 WHERE id = $1`, [mid, JSON.stringify(media)]);
    if (rating) { await recordRating(q, account.id, conversation.id, rating); return { repeat: false as const, conversationId: conversation.id as number, junk: false, rated: true, backIn: false, stopMessageId: null }; }
    await auditIn(q, account.id, { kind: "customer" }, "message_in", conversation.id, { channel, ...(media.length ? { pictures: media.length } : {}) });
    if (wantsIn) {
      // The customer asks to be contacted again. Only they can lift their own opt-out.
      if (plugin.addressKind === "phone") await optBackIn(q, account.id, from, msg.body, conversation.id, channel);
      else { await q.query(`DELETE FROM channel_optouts WHERE channel = $1 AND address = $2`, [channel, from]); await liftSuppression(q, account.id, channel, from); await recordConsent(q, account.id, channel, from, "They sent a word that asks to be contacted again", msg.body, "customer"); }
      await addMessage(q, conversation, "system", `This person asked to be contacted again. Replies on ${plugin.label} can be sent.`);
      return { repeat: false as const, conversationId: conversation.id as number, junk: false, rated: false, backIn: true, stopMessageId: null };
    }
    // Writing to us is agreeing to be answered here.
    // A message nothing could read might be a request to stop, so it is not taken as agreement.
    if (!wantsOut && reading?.read !== false) await consentByWriting(q, account.id, channel, from, msg.body);
    if (!wantsOut) await route(q, account.id, conversation.id, mid, reading?.read ? reading.about : null);
    if (wantsOut) {
      if (plugin.addressKind === "phone") await recordOptOut(q, account.id, "text", from, conversation.id, msg.body);
      else { await q.query(`INSERT INTO channel_optouts (account_id, channel, address) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`, [account.id, channel, from]); await auditIn(q, account.id, { kind: "customer" }, "opted_out", conversation.id, { channel, words: msg.body.slice(0, 200) }); }
      await revokeConsent(q, account.id, channel, from, `They asked to stop: ${msg.body.slice(0, 120)}`);
      await addMessage(q, conversation, "system", channel === "text" ? "This person asked not to be texted. Nothing more will be sent to this number." : `This person asked not to be contacted. Nothing more will be sent to them on ${plugin.label}.`);
    } else {
      if (!conversation.junk) await raiseAlert(q, account.id, started ? "new_conversation" : "new_message", `${plugin.label} from ${from}: ${msg.body.slice(0, 120)}`, conversation.id);
    }
    return { repeat: false as const, conversationId: conversation.id as number, junk: !!conversation.junk, rated: false, backIn: false, stopMessageId: wantsOut ? mid : null };
  });
  if (filed.repeat) return { claimed: true };
  if (filed.backIn) return { claimed: true, conversationId: filed.conversationId, drafted: false };
  if (wantsOut) {
    // One confirmation of the opt-out by text, and only if a person has approved its exact words (a standing yes).
    if (channel === "text") await sendStopConfirmation(account, filed.conversationId, from, filed.stopMessageId ?? null).catch((e) => console.error("[stop-confirm]", (e as Error)?.message));
    return { claimed: true, conversationId: filed.conversationId, optedOut: true };
  }
  if (filed.junk || filed.rated) return { claimed: true, conversationId: filed.conversationId, drafted: false };
  if (reading) await applyReading(account.id, filed.conversationId, reading);
  afterMessage(account.id, filed.conversationId, channel, false, msg.body, from, reading);
  await suggestFor(account, filed.conversationId, msg.body, reading ?? undefined).catch((e) => console.error("[suggest]", (e as Error)?.message));
  const draftId = await makeDraft(account, filed.conversationId, reading ?? undefined);
  return { claimed: true, conversationId: filed.conversationId, drafted: draftId != null };
}

/** One inbound text, already checked. */
export function takeText(msg: { from: string; to: string; body: string; sid?: string }) {
  return takeChannelMessage(textChannel, { line: msg.to, from: msg.from, body: msg.body, id: msg.sid });
}

const DELIVERY_RANK: Record<string, number> = { sent: 1, delivered: 2, read: 3 };
/** A delivery update from a provider. A message only moves forward (sent, delivered, read); a failure is kept unless it was read. */
export async function recordDelivery(plugin: ChannelPlugin, u: StatusUpdate): Promise<boolean> {
  const account = u.line ? await accountByChannelLine(plugin.name, u.line) : null;
  if (!account) return false;
  return withAccount(account.id, async (q) => {
    const m = (await q.query<{ id: number; conversation_id: number; delivery: string | null }>(`SELECT id, conversation_id, delivery FROM messages WHERE provider_id = $1`, [u.providerId])).rows[0];
    if (!m) return false;
    const now = m.delivery ?? "sent";
    if (u.status === "failed" ? now === "read" || now === "failed" : now === "failed" || (DELIVERY_RANK[u.status] ?? 0) <= (DELIVERY_RANK[now] ?? 0)) return false;
    await q.query(`UPDATE messages SET delivery = $2, delivery_at = now(), delivery_note = $3 WHERE id = $1`, [m.id, u.status, u.note ?? null]);
    if (u.status === "failed") {
      await q.query(`UPDATE conversations SET needs_person = true WHERE id = $1`, [m.conversation_id]);
      await q.query(`INSERT INTO alerts (account_id, kind, body, conversation_id) VALUES ($1,'not_delivered',$2,$3)`, [account.id, `A ${plugin.label} message was not delivered${u.note ? `: ${u.note}` : ""}.`.slice(0, 300), m.conversation_id]);
    }
    await auditIn(q, account.id, { kind: "system" }, "delivery_update", m.conversation_id, { channel: plugin.name, status: u.status, ...(u.note ? { note: u.note } : {}) });
    return true;
  });
}

const clean = (v: unknown, max: number): string => (typeof v === "string" ? v.replace(/[\u0000-\u0008\u000b-\u001f]/g, "").trim().slice(0, max) : "");
/** The field a person never sees. A robot fills it in, and its enquiry is dropped without a word. */
export const TRAP_FIELD = "leave_blank";

export function registerInbound(app: Express): void {
  // Public addresses are called from other sites (the chat script), with no cookies.
  app.use("/api/public", (req, res, next) => {
    res.set("Access-Control-Allow-Origin", "*");
    res.set("Access-Control-Allow-Headers", "content-type");
    res.set("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
    if (req.method === "OPTIONS") return res.status(204).end();
    next();
  });

  app.post("/api/public/chat", async (req: Request, res: Response) => {
    try {
      const account = await accountByChatKey(req.body?.key);
      if (!account) return res.status(404).json({ error: "This chat is not set up." });
      let visitorKey = req.body?.visitorKey;
      const message = clean(req.body?.message, CHAT_MAX_CHARS + 1);
      // A visitor the business's own server vouches for. A token that does not check out stops the message here.
      let identity: Identity | null = null;
      if (req.body?.identity != null && req.body.identity !== "") {
        const checked = await checkIdentityToken(account.id, req.body.identity);
        if (!checked.ok) { await audit(account.id, { kind: "customer" }, "inbound_refused", null, { channel: "web", why: checked.why }); return res.status(401).json({ error: checked.why }); }
        identity = checked.identity; visitorKey = checked.visitorKey;
      }
      else if (!isVisitorKey(visitorKey)) return res.status(400).json({ error: "Bad visitor key." });
      if (!message) return res.status(400).json({ error: "Say something first." });
      if (message.length > CHAT_MAX_CHARS) return res.status(400).json({ error: `Please keep it under ${CHAT_MAX_CHARS} characters.` });
      if (!limiters.chat.allow(ipOf(req), account.id)) return res.status(429).json({ error: "Too many messages just now. Please try again in a few minutes." });
      const email = clean(req.body?.email, 320);
      const out = await takeChatMessage(account, visitorKey, message, identity ? { name: identity.name ?? undefined, email: identity.email } : { name: clean(req.body?.name, 120) || undefined, email: EMAIL_RE.test(email) ? email : undefined });
      if (identity) await withAccount(account.id, (q) => q.query(`UPDATE conversations SET verified_identity = $2 WHERE id = $1`, [out.conversationId, JSON.stringify({ email: identity!.email, name: identity!.name, id: identity!.id, at: new Date().toISOString() })]));
      res.json({ reply: out.reply, by: out.by, needsPerson: out.needsPerson, source: out.source?.title ?? null });
    } catch (e) {
      console.error("[chat]", (e as Error)?.message);
      res.status(500).json({ error: "Something went wrong. Please try again." });
    }
  });

  // The visitor's page asks for anything new (a person's reply). It can read only its own conversation.
  app.get("/api/public/chat", async (req: Request, res: Response) => {
    try {
      const account = await accountByChatKey(req.query.key);
      let visitorKey = req.query.visitorKey;
      if (!account) return res.status(404).json({ messages: [] });
      // A checked visitor's chat can be read only with a token that checks out, never by its key alone.
      if (req.query.identity) { const checked = await checkIdentityToken(account.id, req.query.identity); if (!checked.ok) return res.status(401).json({ messages: [], error: checked.why }); visitorKey = checked.visitorKey; }
      else if (!isVisitorKey(visitorKey)) return res.status(404).json({ messages: [] });
      if (!limiters.chatRead.allow(ipOf(req), account.id)) return res.status(429).json({ messages: [] });
      const after = Number(req.query.after) || 0;
      const rows = await withAccount(account.id, async (q) => {
        const c = (await q.query(`SELECT id FROM conversations WHERE channel = 'web' AND visitor_key = $1`, [visitorKey])).rows[0];
        return c ? messagesOf(q, c.id, after) : [];
      });
      res.json({ messages: rows.map((m) => ({ id: m.id, from: m.sender, body: m.body })) });
    } catch (e) {
      console.error("[chat-read]", (e as Error)?.message);
      res.status(500).json({ messages: [] });
    }
  });

  // The chat as a plain page, for a link in an email signature or on a site that allows no outside script.
  // No script runs on it: a form posts the message and the page is drawn again. The visitor is remembered by a
  // cookie that only this page reads.
  const plainCookie = (key: string) => `ibx_v_${key.replace(/[^A-Za-z0-9_-]/g, "")}`;
  const plainVisitor = (req: Request, res: Response, key: string): string => {
    const name = plainCookie(key), had = new RegExp(`(?:^|; )${name}=([A-Za-z0-9_-]{24,64})`).exec(String(req.headers.cookie ?? ""))?.[1];
    if (had) return had;
    const made = crypto.randomBytes(24).toString("base64url");
    res.append("Set-Cookie", `${name}=${made}; Path=/c/; HttpOnly; SameSite=Lax; Max-Age=${180 * 86400}${ENV.publicUrl.startsWith("https") ? "; Secure" : ""}`);
    return made;
  };
  const esc = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);
  const plainPage = async (req: Request, res: Response, said?: string) => {
    const account = await accountByChatKey(req.params.key);
    res.set("Content-Type", "text/html; charset=utf-8").set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'").set("Cache-Control", "no-store");
    if (!account) return res.status(404).send(`<!doctype html><meta charset="utf-8"><title>Chat</title><body style="font:16px system-ui;max-width:480px;margin:15vh auto;padding:0 16px"><h1 style="font-size:22px">This chat is not set up.</h1></body>`);
    const lang = chatLang(req.query.lang ?? req.headers["accept-language"]), T = CHAT_TEXT[lang];
    const visitorKey = plainVisitor(req, res, account.chat_key);
    const rows = await withAccount(account.id, async (q) => {
      const c = (await q.query(`SELECT id FROM conversations WHERE channel = 'web' AND visitor_key = $1`, [visitorKey])).rows[0];
      return c ? messagesOf(q, c.id, 0) : [];
    });
    const self = `/c/${encodeURIComponent(account.chat_key)}${req.query.lang ? `?lang=${lang}` : ""}`;
    res.status(said ? 400 : 200).send(`<!doctype html><html lang="${lang}"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(account.name)}</title>
<body style="font:16px/1.45 system-ui,sans-serif;max-width:560px;margin:0 auto;padding:20px 16px;color:#15181d;background:#fff">
<h1 style="font-size:22px;margin:0 0 4px">${esc(account.name)}</h1><p style="color:#5b6472;margin:0 0 16px">${esc(T.sub)}</p>
${rows.map((m) => `<p style="margin:0 0 10px;padding:8px 12px;border-radius:12px;white-space:pre-wrap;overflow-wrap:anywhere;background:${m.sender === "customer" ? "#e7eeff" : m.sender === "system" ? "transparent" : "#eef1f6"}${m.sender === "system" ? ";color:#5b6472;font-size:14px" : ""}">${m.sender === "system" ? "" : `<strong>${esc(m.sender === "customer" ? T.you : T.us)}:</strong> `}${esc(m.body)}</p>`).join("\n")}
${said ? `<p role="alert" style="color:#b42318">${esc(said)}</p>` : ""}
<form method="post" action="${esc(self)}" style="display:flex;gap:8px;margin-top:16px"><input name="message" required maxlength="${CHAT_MAX_CHARS}" placeholder="${esc(T.placeholder)}" aria-label="${esc(T.placeholder)}" autofocus style="flex:1;font:inherit;padding:10px 12px;border:1px solid #c9ced6;border-radius:8px"><button style="font:inherit;padding:10px 16px;border:0;border-radius:8px;background:#1f5eff;color:#fff">${esc(T.send)}</button></form>
<p style="margin-top:14px"><a href="${esc(self)}">${esc(T.check)}</a></p></body></html>`);
  };
  app.get("/c/:key", async (req: Request, res: Response) => {
    try {
      if (!limiters.chatRead.allow(`plain:${ipOf(req)}`, 0)) return res.status(429).send("Too many requests just now.");
      await plainPage(req, res);
    } catch (e) { console.error("[chat-page]", (e as Error)?.message); res.status(500).send("Something went wrong."); }
  });
  app.post("/c/:key", async (req: Request, res: Response) => {
    try {
      const account = await accountByChatKey(req.params.key);
      if (!account) return plainPage(req, res);
      const T = CHAT_TEXT[chatLang(req.query.lang ?? req.headers["accept-language"])];
      const message = clean(req.body?.message, CHAT_MAX_CHARS + 1);
      if (!message || message.length > CHAT_MAX_CHARS) return plainPage(req, res, T.failed);
      if (!limiters.chat.allow(ipOf(req), account.id)) return plainPage(req, res, "Too many messages just now. Please try again in a few minutes.");
      await takeChatMessage(account, plainVisitor(req, res, account.chat_key), message);
      // Back to the page by GET, so a reload does not post the message again.
      res.redirect(303, `/c/${encodeURIComponent(account.chat_key)}${req.query.lang ? `?lang=${chatLang(req.query.lang)}` : ""}`);
    } catch (e) { console.error("[chat-page]", (e as Error)?.message); res.status(500).send("Something went wrong."); }
  });

  // The public help page: live articles only, with search. Drafts are never shown.
  app.get("/api/public/help", async (req: Request, res: Response) => {
    try {
      const account = await accountByChatKey(req.query.key);
      if (!account) return res.status(404).json({ error: "This help page is not set up." });
      if (!limiters.chat.allow(`help:${ipOf(req)}`, account.id)) return res.status(429).json({ error: "Too many requests just now." });
      const words = clean(req.query.q, 200);
      const articles = await publicArticles(account.id, words);
      res.json({ business: account.name, articles: articles.map((a: any) => ({ id: a.id, title: a.title, body: a.body })) });
    } catch (e) {
      console.error("[help]", (e as Error)?.message);
      res.status(500).json({ error: "Something went wrong." });
    }
  });

  app.post("/api/public/enquiry", async (req: Request, res: Response) => {
    try {
      const account = await accountByChatKey(req.body?.key);
      if (!account) return res.status(404).json({ error: "This form is not set up." });
      // The trap: answer as if it worked, keep nothing.
      if (clean(req.body?.[TRAP_FIELD], 10)) return res.json({ ok: true });
      const name = clean(req.body?.name, 120), email = clean(req.body?.email, 320).toLowerCase(), written = clean(req.body?.message, 4000), message = redact(written).text;
      if (!EMAIL_RE.test(email) || !message) return res.status(400).json({ error: "Please give an email address and a message." });
      if (!limiters.enquiry.allow(ipOf(req), account.id)) return res.status(429).json({ error: "Too many enquiries just now. Please try again later." });
      const filed = await withAccount(account.id, async (q) => {
        const { conversation, started } = await conversationFor(q, account.id, "email", senderKey(email));
        if (!conversation.subject) await q.query(`UPDATE conversations SET subject = $2 WHERE id = $1`, [conversation.id, "Website enquiry"]);
        await noteContact(q, account.id, conversation.id, { name, email });
        const mid = await addMessage(q, conversation, "customer", written, { note: "From the website enquiry form." });
        await auditIn(q, account.id, { kind: "customer" }, "message_in", conversation.id, { channel: "email", via: "enquiry form" });
        if (!conversation.junk) await raiseAlert(q, account.id, started ? "new_conversation" : "new_message", `Website enquiry from ${name || email}: ${message.slice(0, 120)}`, conversation.id);
        return { id: conversation.id as number, mid };
      });
      const reading = await readMessage(account.id, message, filed.id);
      await applyReading(account.id, filed.id, reading);
      await withAccount(account.id, (q) => route(q, account.id, filed.id, filed.mid, reading.read ? reading.about : null));
      await makeDraft(account, filed.id, reading);
      res.json({ ok: true });
    } catch (e) {
      console.error("[enquiry]", (e as Error)?.message);
      res.status(500).json({ error: "Something went wrong. Please try again." });
    }
  });

  app.post("/api/inbound/email", async (req: Request, res: Response) => {
    try {
      const raw = (req as Request & { rawBody?: Buffer }).rawBody ?? Buffer.from("");
      if (!bodySignatureOk(raw, req.headers["x-inbox-signature"], req.headers["x-inbox-time"])) return res.status(403).json({ error: "bad signature, or the post is more than five minutes old" });
      if (!limiters.inbound.allow("email", 0)) return res.status(429).json({ error: "too many" });
      const out = await takeEmail(req.body as InboundEmail);
      res.status(out.status).json(out);
    } catch (e) {
      console.error("[email-in]", (e as Error)?.message);
      res.status(500).json({ error: "not filed" });
    }
  });

  // A mail service reporting a bounce or a spam complaint. Signed the same way as inbound mail.
  app.post("/api/inbound/email-event", async (req: Request, res: Response) => {
    try {
      const raw = (req as Request & { rawBody?: Buffer }).rawBody ?? Buffer.from("");
      if (!bodySignatureOk(raw, req.headers["x-inbox-signature"], req.headers["x-inbox-time"])) return res.status(403).json({ error: "bad signature, or the post is more than five minutes old" });
      const accountId = accountOf([req.body?.to]);
      if (!accountId || !(await accountById(accountId))) return res.status(404).json({ error: "no account has that address" });
      res.json(await takeEmailEvent(accountId, req.body ?? {}));
    } catch (e) { console.error("[email-event]", (e as Error)?.message); res.status(500).json({ error: "not recorded" }); }
  });

  // One-click unsubscribe (RFC 8058). A mail program POSTs here with no page in between; a person who opens the
  // link sees a page with one button. Either way only the address the signed link was made for is opted out.
  app.post("/api/public/unsubscribe", async (req: Request, res: Response) => {
    try {
      const t = readToken("unsubscribe", req.query.t ?? req.body?.t);
      if (!t || !(await accountById(t.accountId))) return res.status(400).json({ error: "This link is not valid." });
      if (!limiters.enquiry.allow(`unsub:${ipOf(req)}`, t.accountId)) return res.status(429).json({ error: "Too many requests just now." });
      await unsubscribe(t.accountId, t.value);
      res.json({ ok: true, message: "You will not be emailed again." });
    } catch (e) { console.error("[unsubscribe]", (e as Error)?.message); res.status(500).json({ error: "Something went wrong." }); }
  });
  app.get("/api/public/unsubscribe", (req: Request, res: Response) => {
    const ok = !!readToken("unsubscribe", req.query.t);
    const t = encodeURIComponent(String(req.query.t ?? ""));
    res.set("Content-Type", "text/html; charset=utf-8").set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'");
    res.status(ok ? 200 : 400).send(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Unsubscribe</title><body style="font:16px system-ui;max-width:420px;margin:15vh auto;padding:0 16px">${ok
      ? `<h1 style="font-size:22px">Stop these emails?</h1><form method="post" action="/api/public/unsubscribe?t=${t}"><button style="font:inherit;padding:10px 16px">Yes, unsubscribe me</button></form>`
      : `<h1 style="font-size:22px">This link is not valid.</h1><p>Reply to any of our emails with the word unsubscribe and we will stop.</p>`}</body></html>`);
  });

  // Every messaging channel comes in through one handler. The plug-in checks the request and reads it; the rest is shared.
  const takeFromProvider = async (name: string, req: Request, res: Response) => {
    const plugin = channelByName(name);
    if (!plugin) return res.status(404).json({ error: "There is no such channel." });
    res.set("Content-Type", plugin.answer.type);
    try {
      const pr: ProviderRequest = { url: `${ENV.publicUrl.replace(/\/$/, "")}${req.originalUrl}`, method: req.method, headers: req.headers as Record<string, unknown>, rawBody: (req as Request & { rawBody?: Buffer }).rawBody ?? Buffer.from(""), body: req.body ?? {}, query: req.query as Record<string, unknown> };
      if (req.method === "GET") {
        const answer = plugin.challenge?.(pr) ?? null;
        return answer == null ? res.status(403).send("") : res.set("Content-Type", "text/plain").send(answer);
      }
      const ok = plugin.verify(pr);
      // Always refused when the request cannot be checked. Nothing in it is read.
      if (!ok.ok) { console.warn(`[${name}-in] refused: ${ok.reason}`); return res.status(403).send(plugin.answer.body); }
      if (!limiters.inbound.allow(name, 0)) return res.status(429).send(plugin.answer.body);
      const { messages, statuses } = plugin.parse(pr);
      for (const m of messages.slice(0, 50)) {
        const out = await takeChannelMessage(plugin, m);
        if (!out.claimed) console.log(`[${name}-in] a message to a line no account owns was dropped`);
      }
      for (const u of statuses.slice(0, 100)) await recordDelivery(plugin, u);
      // Never an automatic reply to the customer: the answer is for the provider only.
      return res.send(plugin.answer.body);
    } catch (e) {
      console.error(`[${name}-in]`, (e as Error)?.message);
      return res.status(500).send(plugin.answer.body);
    }
  };
  // Two methods only: GET is a provider proving it owns the address, POST carries messages. Nothing else is answered.
  for (const method of ["get", "post"] as const) app[method]("/api/inbound/channel/:name", (req, res) => { void takeFromProvider(String(req.params.name), req, res); });

  // A picture going out with a message is fetched by the carrier from here. The link is signed and names one file.
  app.get("/api/public/media/:token", async (req: Request, res: Response) => {
    try {
      const t = readToken("media", req.params.token);
      const [id, until] = (t?.value ?? "").split(":").map(Number);
      if (!t || !id || !(until > Date.now())) return res.status(404).send("");
      const f = (await withAccount(t.accountId, (q) => q.query<{ mime: string; content: Uint8Array }>(`SELECT mime, content FROM attachments WHERE id = $1 AND draft_id IS NOT NULL`, [id]))).rows[0];
      if (!f || !/^image\/(jpeg|png|gif)$/.test(f.mime)) return res.status(404).send("");
      res.set("Content-Type", f.mime).set("Cache-Control", "private, max-age=600").send(Buffer.from(f.content));
    } catch (e) { console.error("[media]", (e as Error)?.message); res.status(500).send(""); }
  });
}
