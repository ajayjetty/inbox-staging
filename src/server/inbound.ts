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
import { auditIn } from "./audit";
import { raiseAlert } from "./alerts";
import { answerFrom, asksForPerson, makeDraft } from "./answerer";
import { addMessage, conversationFor, isVisitorKey, messagesOf, noteContact, promptTail, whoOf } from "./conversations";
import { accountOf, bareAddress, bodySignatureOk, displayName, htmlToText, senderKey, whyNotAnswered } from "./emailAddress";
import { publicArticles, searchIn } from "./knowledge";
import { isOptOutRequest, recordOptOut } from "./optOuts";
import { phoneKey } from "./phone";
import { phrasesIn, rulesOf } from "./rules";
import { route } from "./routing";
import { attachmentRefusal, MAX_ATTACHMENTS, messageIds, normalSubject, safeFilename, sanitizeHtml, trimQuoted } from "./emailParse";
import { closedLine, isUpset, recordHandoff, type HandoffReason } from "./handoff";
import { settingsOf } from "./settings";
import { suggestFor } from "./suggest";
import { ratingIn, recordRating } from "./satisfaction";
import { bounceIn, recordBounce, sendAcknowledgement, sendStopConfirmation, takeEmailEvent, unsubscribe } from "./emailEvents";
import { consentByWriting, isStartWord, optBackIn } from "./texting";
import { readToken } from "./secrets";
import { recordGap } from "./reviews";
import { LIMITS, makeLimiter } from "./rateLimit";

export const CHAT_MAX_CHARS = 800;
export const PERSON_WILL_REPLY = "Thanks. A person on the team will reply here.";
export const ASKED_FOR_PERSON = "I have asked a person on the team to reply here.";
export const PERSON_FOR_TOPIC = "A person on the team will reply to this here.";
export const SORRY_PERSON = "I am sorry about this. I have asked a person on the team to reply here.";

export const limiters = { chat: makeLimiter(LIMITS.chat), enquiry: makeLimiter(LIMITS.enquiry), inbound: makeLimiter(LIMITS.inbound) };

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
export async function takeChatMessage(account: Account, visitorKey: string, message: string, contact: { name?: string; email?: string } = {}, now: Date = new Date()): Promise<{ reply: string; by: "ai" | "system"; needsPerson: boolean; conversationId: number; source?: { articleId: number; title: string } }> {
  const filed = await withAccount(account.id, async (q) => {
    const { conversation, started } = await conversationFor(q, account.id, "web", visitorKey);
    const mid = await addMessage(q, conversation, "customer", message);
    const email = contact.email || EMAIL_RE.exec(message)?.[0];
    if (email || contact.name) await noteContact(q, account.id, conversation.id, { name: contact.name, email });
    await route(q, account.id, conversation.id, mid, message);
    await auditIn(q, account.id, { kind: "customer" }, "message_in", conversation.id, { channel: "web" });
    if (!conversation.junk) await raiseAlert(q, account.id, started ? "new_conversation" : "new_message", `Website chat: ${message.slice(0, 120)}`, conversation.id);
    const rows = await messagesOf(q, conversation.id);
    return { conversation, rows, passages: await searchIn(q, message) };
  });
  const c = filed.conversation;
  const say = async (sender: "ai" | "system", text: string, patch: { needsPerson?: boolean; pause?: boolean }, action: "ai_answered" | "ai_did_not_know" | "status_changed", src?: { articleId: number; passage: string }) =>
    withAccount(account.id, async (q) => {
      await addMessage(q, c as { id: number; account_id: number }, sender, text, src ? { articleId: src.articleId, passage: src.passage } : {});
      if (patch.needsPerson || patch.pause) {
        await q.query(`UPDATE conversations SET needs_person = needs_person OR $2, ai_paused = ai_paused OR $3 WHERE id = $1`, [c.id, !!patch.needsPerson, !!patch.pause]);
        await raiseAlert(q, account.id, "needs_person", `${whoOf(c)} is waiting for a person on the website chat.`, c.id);
      }
      await auditIn(q, account.id, sender === "ai" ? { kind: "model" } : { kind: "system" }, action, c.id, src ? { articleId: src.articleId } : {});
    });

  // A person has taken this chat, or the visitor asked for one: the AI stays quiet.
  if (c.taken_over_by != null || c.ai_paused) return { reply: "", by: "system", needsPerson: true, conversationId: c.id };

  // Every way out to a person goes through here: the visitor is told, with the next opening time if the desk is
  // closed, and the ticket gets the reason, a summary and the facts gathered.
  const handOver = async (sender: "ai" | "system", line: string, reason: HandoffReason, pause: boolean, action: "ai_did_not_know" | "status_changed") => {
    const schedule = await settingsOf(account.id);
    const text = `${line}${closedLine(schedule, now)}`;
    await say(sender, text, { needsPerson: true, pause }, action);
    await withAccount(account.id, (q) => recordHandoff(q, account.id, c, reason, message, filed.passages.map((p) => p.title), now));
    await suggestFor(account, c.id, message).catch((e) => console.error("[suggest]", (e as Error)?.message));
    return { reply: text, by: sender, needsPerson: true, conversationId: c.id as number };
  };

  // Topics the account has said always go to a person: the AI does not try.
  if (phrasesIn(message, (await rulesOf(account.id)).alwaysPerson).length) return handOver("system", PERSON_FOR_TOPIC, "topic", false, "status_changed");
  if (asksForPerson(message)) return handOver("system", ASKED_FOR_PERSON, "asked_for_person", true, "status_changed");
  // An upset customer gets a person, not an article.
  if (isUpset(message)) return handOver("system", SORRY_PERSON, "upset", true, "status_changed");
  // The account chose to approve every chat answer: the visitor is told a person will reply, and a draft waits.
  if (account.web_chat_mode === "draft") {
    const out = await handOver("system", PERSON_WILL_REPLY, "approval_mode", false, "status_changed");
    await makeDraft(account, c.id);
    return out;
  }
  const found = await answerFrom(account, "chat", message, promptTail(filed.rows as Row[] as Array<{ sender: string; body: string }>), filed.passages);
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
  const body = trimQuoted(full).visible.slice(0, 20_000);
  const htmlSafe = mail.html ? sanitizeHtml(mail.html).slice(0, 300_000) : null;
  const quietHeader = whyNotAnswered({ from: mail.from, headers: mail.headers });
  const wantsOut = !quietHeader && (isOptOutRequest(body) || /^\s*unsubscribe\s*$/i.test(mail.subject ?? ""));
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
    const mid = await addMessage(q, conversation, "customer", body, { note: notes || null });
    if (mid != null) {
      await q.query(`UPDATE messages SET full_body = $2, html_safe = $3, cc = $4, email_message_id = $5 WHERE id = $1`, [mid, full === body ? null : full, htmlSafe, cc.length ? cc : null, ownId]);
      if (ownId) await q.query(`INSERT INTO email_ids (account_id, conversation_id, message_id, direction) VALUES ($1,$2,$3,'in') ON CONFLICT DO NOTHING`, [account.id, conversation.id, ownId]);
      for (const f of files) await q.query(`INSERT INTO attachments (account_id, conversation_id, message_id, filename, mime, size, content) VALUES ($1,$2,$3,$4,$5,$6,$7)`, [account.id, conversation.id, mid, f.filename, f.mime, f.bytes.length, f.bytes]);
    }
    await auditIn(q, account.id, { kind: "customer" }, "message_in", conversation.id, { channel: "email", quiet: quiet ?? undefined, files: files.length || undefined });
    if (refusedFiles.length) await auditIn(q, account.id, { kind: "system" }, "attachment_refused", conversation.id, { files: refusedFiles });
    if (rating) { await recordRating(q, account.id, conversation.id, rating); return { repeat: false as const, conversationId: conversation.id as number, junk: false, rated: true, quiet }; }
    if (!quiet && !wantsOut) await route(q, account.id, conversation.id, mid, `${mail.subject ?? ""} ${body}`);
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
  if (filed.started) await sendAcknowledgement(account, filed.conversationId).catch((e) => console.error("[ack]", (e as Error)?.message));
  await suggestFor(account, filed.conversationId, `${mail.subject ?? ""} ${body}`).catch((e) => console.error("[suggest]", (e as Error)?.message));
  const draftId = await makeDraft(account, filed.conversationId);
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

/** The text carrier's signature (Twilio's scheme): HMAC-SHA1 of the full address plus each field name and value, sorted. */
export function textSignature(url: string, params: Record<string, string>, token: string): string {
  const data = Object.keys(params).sort().reduce((acc, k) => acc + k + params[k], url);
  return crypto.createHmac("sha1", token).update(Buffer.from(data, "utf8")).digest("base64");
}
export function textSignatureOk(url: string, params: Record<string, string>, given: unknown, token = ENV.twilioAuthToken): { ok: boolean; reason?: string } {
  if (!token) return { ok: false, reason: "TWILIO_AUTH_TOKEN is not set, so no inbound text can be trusted" };
  if (typeof given !== "string" || !given) return { ok: false, reason: "no signature on the request" };
  const want = textSignature(url, params, token);
  const ok = given.length === want.length && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(want));
  return ok ? { ok: true } : { ok: false, reason: "the signature did not match" };
}

/** One inbound text, already checked. */
export async function takeText(msg: { from: string; to: string; body: string; sid?: string }): Promise<{ claimed: boolean; conversationId?: number; optedOut?: boolean; drafted?: boolean }> {
  const account = await accountByTextLine(msg.to);
  if (!account) return { claimed: false };
  const from = phoneKey(msg.from);
  if (!from || !msg.body.trim()) return { claimed: false };
  const wantsOut = isOptOutRequest(msg.body);
  const wantsIn = !wantsOut && isStartWord(msg.body);
  const filed = await withAccount(account.id, async (q) => {
    if (msg.sid) {
      const first = await q.query(`INSERT INTO inbound_seen (account_id, provider_key) VALUES ($1,$2) ON CONFLICT DO NOTHING RETURNING id`, [account.id, `text:${msg.sid}`]);
      if (!first.rows.length) return { repeat: true as const };
    }
    const { conversation, started } = await conversationFor(q, account.id, "text", from);
    await noteContact(q, account.id, conversation.id, { phone: from });
    const rating = conversation.csat_asked_at && conversation.csat == null ? ratingIn(msg.body) : null;
    const mid = await addMessage(q, conversation, "customer", msg.body.slice(0, 2000), { note: rating ? "A satisfaction rating. The ticket stays solved." : null });
    if (rating) { await recordRating(q, account.id, conversation.id, rating); return { repeat: false as const, conversationId: conversation.id as number, junk: false, rated: true }; }
    await auditIn(q, account.id, { kind: "customer" }, "message_in", conversation.id, { channel: "text" });
    if (wantsIn) {
      // The customer asks to be texted again. Only they can lift their own opt-out.
      await optBackIn(q, account.id, from, msg.body, conversation.id);
      await addMessage(q, conversation, "system", "This person asked to be texted again. Replies to this number can be sent.");
      return { repeat: false as const, conversationId: conversation.id as number, junk: false, rated: false, backIn: true, stopMessageId: null };
    }
    // Writing to us is agreeing to be answered here.
    if (!wantsOut) await consentByWriting(q, account.id, "text", from, msg.body);
    if (!wantsOut) await route(q, account.id, conversation.id, mid, msg.body);
    if (wantsOut) {
      await recordOptOut(q, account.id, "text", from, conversation.id, msg.body);
      await addMessage(q, conversation, "system", "This person asked not to be texted. Nothing more will be sent to this number.");
    } else {
      if (!conversation.junk) await raiseAlert(q, account.id, started ? "new_conversation" : "new_message", `Text from ${from}: ${msg.body.slice(0, 120)}`, conversation.id);
    }
    return { repeat: false as const, conversationId: conversation.id as number, junk: !!conversation.junk, rated: false, backIn: false, stopMessageId: wantsOut ? mid : null };
  });
  if (filed.repeat) return { claimed: true };
  if (filed.backIn) return { claimed: true, conversationId: filed.conversationId, drafted: false };
  if (wantsOut) {
    // One confirmation of the opt-out, and only if a person has approved its exact words (a standing yes).
    await sendStopConfirmation(account, filed.conversationId, from, filed.stopMessageId ?? null).catch((e) => console.error("[stop-confirm]", (e as Error)?.message));
    return { claimed: true, conversationId: filed.conversationId, optedOut: true };
  }
  if (filed.junk || ("rated" in filed && filed.rated)) return { claimed: true, conversationId: filed.conversationId, drafted: false };
  await suggestFor(account, filed.conversationId, msg.body).catch((e) => console.error("[suggest]", (e as Error)?.message));
  const draftId = await makeDraft(account, filed.conversationId);
  return { claimed: true, conversationId: filed.conversationId, drafted: draftId != null };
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
      const visitorKey = req.body?.visitorKey;
      const message = clean(req.body?.message, CHAT_MAX_CHARS + 1);
      if (!isVisitorKey(visitorKey)) return res.status(400).json({ error: "Bad visitor key." });
      if (!message) return res.status(400).json({ error: "Say something first." });
      if (message.length > CHAT_MAX_CHARS) return res.status(400).json({ error: `Please keep it under ${CHAT_MAX_CHARS} characters.` });
      if (!limiters.chat.allow(ipOf(req), account.id)) return res.status(429).json({ error: "Too many messages just now. Please try again in a few minutes." });
      const email = clean(req.body?.email, 320);
      const out = await takeChatMessage(account, visitorKey, message, { name: clean(req.body?.name, 120) || undefined, email: EMAIL_RE.test(email) ? email : undefined });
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
      const visitorKey = req.query.visitorKey;
      if (!account || !isVisitorKey(visitorKey)) return res.status(404).json({ messages: [] });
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
      const name = clean(req.body?.name, 120), email = clean(req.body?.email, 320).toLowerCase(), message = clean(req.body?.message, 4000);
      if (!EMAIL_RE.test(email) || !message) return res.status(400).json({ error: "Please give an email address and a message." });
      if (!limiters.enquiry.allow(ipOf(req), account.id)) return res.status(429).json({ error: "Too many enquiries just now. Please try again later." });
      const conversationId = await withAccount(account.id, async (q) => {
        const { conversation, started } = await conversationFor(q, account.id, "email", senderKey(email));
        if (!conversation.subject) await q.query(`UPDATE conversations SET subject = $2 WHERE id = $1`, [conversation.id, "Website enquiry"]);
        await noteContact(q, account.id, conversation.id, { name, email });
        const mid = await addMessage(q, conversation, "customer", message, { note: "From the website enquiry form." });
        await route(q, account.id, conversation.id, mid, message);
        await auditIn(q, account.id, { kind: "customer" }, "message_in", conversation.id, { channel: "email", via: "enquiry form" });
        if (!conversation.junk) await raiseAlert(q, account.id, started ? "new_conversation" : "new_message", `Website enquiry from ${name || email}: ${message.slice(0, 120)}`, conversation.id);
        return conversation.id as number;
      });
      await makeDraft(account, conversationId);
      res.json({ ok: true });
    } catch (e) {
      console.error("[enquiry]", (e as Error)?.message);
      res.status(500).json({ error: "Something went wrong. Please try again." });
    }
  });

  app.post("/api/inbound/email", async (req: Request, res: Response) => {
    try {
      const raw = (req as Request & { rawBody?: Buffer }).rawBody ?? Buffer.from("");
      if (!bodySignatureOk(raw, req.headers["x-inbox-signature"])) return res.status(403).json({ error: "bad signature" });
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
      if (!bodySignatureOk(raw, req.headers["x-inbox-signature"])) return res.status(403).json({ error: "bad signature" });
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

  app.post("/api/inbound/text", async (req: Request, res: Response) => {
    res.set("Content-Type", "text/xml");
    const EMPTY = "<Response></Response>";
    try {
      const params = (req.body ?? {}) as Record<string, string>;
      const url = `${ENV.publicUrl.replace(/\/$/, "")}${req.originalUrl}`;
      const sig = textSignatureOk(url, params, req.headers["x-twilio-signature"]);
      // Always refused when the signature cannot be checked. There is no "allowed outside production".
      if (!sig.ok) { console.warn(`[text-in] refused: ${sig.reason}`); return res.status(403).send(EMPTY); }
      if (!limiters.inbound.allow("text", 0)) return res.status(429).send(EMPTY);
      const from = clean(params.From, 40), to = clean(params.To, 40), body = clean(params.Body, 2000);
      if (!from || !to || !body) return res.send(EMPTY);
      const out = await takeText({ from, to, body, sid: clean(params.MessageSid, 64) || undefined });
      if (!out.claimed) console.log("[text-in] a text to a line no account owns was dropped");
      // Never an automatic reply: the answer is an empty response. A person approves anything that goes back.
      return res.send(EMPTY);
    } catch (e) {
      console.error("[text-in]", (e as Error)?.message);
      return res.status(500).send(EMPTY);
    }
  });
}
