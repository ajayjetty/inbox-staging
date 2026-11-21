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
import { sys, withAccount, type Row } from "./db";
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
import { closedLine, isUpset, recordHandoff, type HandoffReason } from "./handoff";
import { settingsOf } from "./settings";
import { suggestFor } from "./suggest";
import { ratingIn, recordRating } from "./satisfaction";
import { recordGap } from "./reviews";
import { LIMITS, makeLimiter } from "./rateLimit";

export const CHAT_MAX_CHARS = 800;
export const PERSON_WILL_REPLY = "Thanks. A person on the team will reply here.";
export const ASKED_FOR_PERSON = "I have asked a person on the team to reply here.";
export const PERSON_FOR_TOPIC = "A person on the team will reply to this here.";
export const SORRY_PERSON = "I am sorry about this. I have asked a person on the team to reply here.";

export const limiters = { chat: makeLimiter(LIMITS.chat), enquiry: makeLimiter(LIMITS.enquiry), inbound: makeLimiter(LIMITS.inbound) };

type Account = { id: number; name: string; chat_key: string; text_line: string | null; web_chat_mode: string };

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

export type InboundEmail = { to: string | string[]; from: string; subject?: string; text?: string; html?: string; messageId?: string; headers?: Record<string, unknown> };

/** One mail forwarded to an account's signed address. */
export async function takeEmail(mail: InboundEmail): Promise<{ status: number; why?: string; conversationId?: number; drafted?: boolean; optedOut?: boolean }> {
  const tos = Array.isArray(mail.to) ? mail.to : [mail.to];
  const accountId = accountOf(tos);
  if (!accountId) return { status: 404, why: "no account has that address" };
  const account = await accountById(accountId);
  if (!account) return { status: 404, why: "no account has that address" };
  const from = bareAddress(mail.from);
  if (!from.includes("@")) return { status: 400, why: "no sender" };
  const body = (mail.text?.trim() || htmlToText(mail.html ?? "")).slice(0, 20_000);
  if (!body) return { status: 400, why: "empty mail" };
  const quiet = whyNotAnswered({ from: mail.from, headers: mail.headers });
  const wantsOut = !quiet && (isOptOutRequest(body) || /^\s*unsubscribe\s*$/i.test(mail.subject ?? ""));

  const filed = await withAccount(account.id, async (q) => {
    if (mail.messageId) {
      const first = await q.query(`INSERT INTO inbound_seen (account_id, provider_key) VALUES ($1,$2) ON CONFLICT DO NOTHING RETURNING id`, [account.id, `email:${mail.messageId}`]);
      if (!first.rows.length) return { repeat: true as const };
    }
    const { conversation, started } = await conversationFor(q, account.id, "email", senderKey(from));
    if (mail.subject && !conversation.subject) await q.query(`UPDATE conversations SET subject = $2 WHERE id = $1`, [conversation.id, mail.subject.slice(0, 300)]);
    await noteContact(q, account.id, conversation.id, { name: displayName(mail.from), email: from });
    const rating = !quiet && conversation.csat_asked_at && conversation.csat == null ? ratingIn(body) : null;
    const mid = await addMessage(q, conversation, "customer", body, { note: quiet ? `No draft: ${quiet}.` : rating ? "A satisfaction rating. The ticket stays solved." : null });
    if (rating) { await recordRating(q, account.id, conversation.id, rating); return { repeat: false as const, conversationId: conversation.id as number, junk: false, rated: true }; }
    if (!quiet && !wantsOut) await route(q, account.id, conversation.id, mid, `${mail.subject ?? ""} ${body}`);
    await auditIn(q, account.id, { kind: "customer" }, "message_in", conversation.id, { channel: "email", quiet: quiet ?? undefined });
    if (wantsOut) {
      await recordOptOut(q, account.id, "email", from, conversation.id, body);
      await addMessage(q, conversation, "system", "This person asked not to be emailed. Nothing more will be sent to this address.");
    } else if (!quiet) {
      if (!conversation.junk) await raiseAlert(q, account.id, started ? "new_conversation" : "new_message", `Email from ${from}: ${(mail.subject || body).slice(0, 120)}`, conversation.id);
    }
    return { repeat: false as const, conversationId: conversation.id as number, junk: !!conversation.junk };
  });
  if (filed.repeat) return { status: 200, why: "already received" };
  if (wantsOut) return { status: 200, conversationId: filed.conversationId, optedOut: true };
  if (quiet) return { status: 200, conversationId: filed.conversationId, drafted: false, why: quiet };
  if (filed.junk) return { status: 200, conversationId: filed.conversationId, drafted: false, why: "marked as junk" };
  if ("rated" in filed && filed.rated) return { status: 200, conversationId: filed.conversationId, drafted: false, why: "a satisfaction rating" };
  await suggestFor(account, filed.conversationId, `${mail.subject ?? ""} ${body}`).catch((e) => console.error("[suggest]", (e as Error)?.message));
  const draftId = await makeDraft(account, filed.conversationId);
  return { status: 200, conversationId: filed.conversationId, drafted: draftId != null };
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
    if (!wantsOut) await route(q, account.id, conversation.id, mid, msg.body);
    await auditIn(q, account.id, { kind: "customer" }, "message_in", conversation.id, { channel: "text" });
    if (wantsOut) {
      await recordOptOut(q, account.id, "text", from, conversation.id, msg.body);
      await addMessage(q, conversation, "system", "This person asked not to be texted. Nothing more will be sent to this number.");
    } else {
      if (!conversation.junk) await raiseAlert(q, account.id, started ? "new_conversation" : "new_message", `Text from ${from}: ${msg.body.slice(0, 120)}`, conversation.id);
    }
    return { repeat: false as const, conversationId: conversation.id as number, junk: !!conversation.junk };
  });
  if (filed.repeat) return { claimed: true };
  if (wantsOut) return { claimed: true, conversationId: filed.conversationId, optedOut: true };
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
