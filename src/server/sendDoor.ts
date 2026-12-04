/**
 * THE ONE DOOR A MESSAGE TO A CUSTOMER GOES OUT BY. Nothing goes without a person's yes.
 *
 * Every reply to a customer by email, by text, or typed by a person into a web chat is this function. It is the only
 * file that calls a carrier. Before anything goes it:
 *  - takes the yes, typed (SendApproval): no yes, or a yes that names nobody, sends nothing;
 *  - checks the words are exactly the words that were approved;
 *  - reads who has opted out, strictly: a failed read sends nothing;
 *  - takes ONE person, never a list: there is no bulk path. An email may carry copies, but only to addresses the
 *    customer themselves put on the conversation;
 *  - refuses an address that has bounced;
 *  - writes a send-once claim, so the same message cannot go twice.
 * Every outcome is written to the audit trail.
 *
 * Carried over from the parent engine's send door, cut down to what a service desk needs.
 */
import crypto from "node:crypto";
import { audit } from "./audit";
import { carrierForAccount, type OutFile } from "./carriers";
import { ENV } from "./env";
import { optedOut, OPT_OUTS_NOT_READ } from "./optOuts";
import { signToken } from "./secrets";
import { phoneKey } from "./phone";
import { channelByName } from "./channels";
import { hasConsent, MAX_TEXT_SEGMENTS, quietUntil, segmentsOf } from "./texting";
import { claimSend, settleSend, skippedOutcome, type Channel } from "./sendLedger";
import { withAccount } from "./db";
import { isSuppressed } from "./privacy";

/**
 * The yes. Two kinds, and no others:
 *  - pressed: a signed-in person pressed Send on a draft they could see;
 *  - standing: a person approved one fixed text once (the email acknowledgement, or the one confirmation a person
 *    gets after asking us to stop texting), and the account's record of that yes still holds exactly those words. The door reads the record itself; it does not take the caller's word for it.
 */
type SendApproval = { by: "pressed"; userId: number; draftId: number } | { by: "standing"; what: "acknowledgement" | "stop_confirmation" };

function approvalRefused(a: SendApproval | null | undefined): string | null {
  if (!a || typeof a !== "object") return "Nothing was sent: it goes only on a person's yes.";
  if (a.by === "standing") return a.what === "acknowledgement" || a.what === "stop_confirmation" ? null : "Nothing was sent: it goes only on a person's yes.";
  if (a.by !== "pressed") return "Nothing was sent: it goes only on a person's yes.";
  if (!Number.isInteger(a.userId) || a.userId <= 0) return "Nothing was sent: it goes only when a signed-in person presses Send.";
  if (!Number.isInteger(a.draftId) || a.draftId <= 0) return "Nothing was sent: there is no draft this yes belongs to.";
  return null;
}

export const ONE_AT_A_TIME = "Nothing was sent: a reply goes to one person at a time.";
export const MAX_COPIES = 10;

export type DoorResult = { sent: boolean; refused?: string; already?: boolean; /** On record as sent before; `id` is the carrier's. */ went?: true; notRead?: true; carrier?: string; id?: string; droppedCopies?: string[]; quietUntil?: string };

export type DoorOrder = {
  account: { id: number; name: string; text_line?: string | null };
  approval: SendApproval;
  channel: Channel;
  to: string | string[];
  subject?: string;
  body: string;
  conversationId: number;
  /** The customer message this answers. Part of the send-once key. */
  inReplyTo: number | null;
  /** Email only: addresses to copy. Each must already be on the conversation. */
  cc?: string[];
  /** The clock, for tests. Left out, it is now. */
  now?: Date;
};

const lower = (s: unknown): string => String(s ?? "").trim().toLowerCase();

/** The headers every outgoing email carries: its own id, the thread it answers, a loop mark, and one-click unsubscribe. */
async function emailHeaders(accountId: number, conversationId: number, to: string): Promise<Record<string, string>> {
  const known = (await withAccount(accountId, (q) => q.query<{ message_id: string; direction: string }>(`SELECT message_id, direction FROM email_ids WHERE conversation_id = $1 ORDER BY id`, [conversationId]))).rows;
  const lastIn = [...known].reverse().find((k) => k.direction === "in")?.message_id;
  const link = `${ENV.publicUrl.replace(/\/$/, "")}/api/public/unsubscribe?t=${signToken("unsubscribe", accountId, lower(to))}`;
  return {
    "Message-ID": `<${crypto.randomBytes(12).toString("hex")}.${conversationId}@${ENV.inboundEmailDomain}>`,
    ...(lastIn ? { "In-Reply-To": lastIn } : {}),
    ...(known.length ? { References: known.slice(-20).map((k) => k.message_id).join(" ") } : {}),
    "X-Inbox-Loop": "1",
    // RFC 8058: a mail program can unsubscribe the reader with one POST to this address, with no page in between.
    "List-Unsubscribe": `<${link}>`,
    "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
  };
}

export async function sendToCustomer(o: DoorOrder): Promise<DoorResult> {
  const accountId = o.account.id;
  const userId = o.approval?.by === "pressed" ? o.approval.userId : null;
  const actor = userId ? { kind: "person" as const, userId } : { kind: "system" as const };
  const refuse = async (why: string, extra: Partial<DoorResult> = {}): Promise<DoorResult> => {
    await audit(accountId, actor, "send_refused", o.conversationId, { why, channel: o.channel });
    return { sent: false, refused: why, ...extra };
  };

  const why = approvalRefused(o.approval);
  if (why) return refuse(why);
  let draftId: number | null = null;
  if (o.approval.by === "pressed") {
    // The yes must be for a draft that exists in this account and conversation, approved by this person, with these words.
    draftId = o.approval.draftId;
    const draft = (await withAccount(accountId, (q) => q.query<{ status: string; approved_by: number | null; conversation_id: number; body: string }>(
      `SELECT status, approved_by, conversation_id, body FROM drafts WHERE id = $1`, [draftId]))).rows[0];
    if (!draft || draft.conversation_id !== o.conversationId) return refuse("Nothing was sent: there is no draft this yes belongs to.");
    if (draft.approved_by !== o.approval.userId) return refuse("Nothing was sent: this draft has no yes from you on record.");
    if (draft.body !== o.body) return refuse("Nothing was sent: the words are not the words that were approved.");
  } else {
    // A standing yes: the account's own record must show who approved it, and the words must be exactly those approved.
    const s = (await withAccount(accountId, (q) => q.query<{ ack_text: string | null; ack_approved_by: number | null; stop_text: string | null; stop_approved_by: number | null }>(`SELECT ack_text, ack_approved_by, stop_text, stop_approved_by FROM account_settings LIMIT 1`))).rows[0];
    if (o.approval.what === "acknowledgement") {
      if (!s?.ack_approved_by || !s.ack_text) return refuse("Nothing was sent: nobody has approved an acknowledgement for this account.");
      if (s.ack_text !== o.body) return refuse("Nothing was sent: the words are not the words that were approved.");
      if (o.channel !== "email") return refuse("Nothing was sent: an acknowledgement goes by email only.");
      if (o.cc?.length) return refuse("Nothing was sent: an acknowledgement goes to the sender only.");
    } else {
      if (!s?.stop_approved_by || !s.stop_text) return refuse("Nothing was sent: nobody has approved a stop confirmation for this account.");
      if (s.stop_text !== o.body) return refuse("Nothing was sent: the words are not the words that were approved.");
      if (o.channel !== "text") return refuse("Nothing was sent: a stop confirmation goes by text only.");
      if (o.inReplyTo == null) return refuse("Nothing was sent: a stop confirmation answers a stop request and nothing else.");
    }
  }

  if (Array.isArray(o.to)) { if (o.to.length !== 1) return refuse(ONE_AT_A_TIME); }
  const to = String(Array.isArray(o.to) ? o.to[0] : o.to ?? "").trim();
  if (!to) return refuse("Nothing was sent: there is nobody to send it to.");
  if (/[,;]/.test(to)) return refuse(ONE_AT_A_TIME);
  const body = String(o.body ?? "").trim();
  if (!body) return refuse("Nothing was sent: the message is empty.");

  let cc: string[] = [];
  const droppedCopies: string[] = [];
  if (o.cc?.length) {
    if (o.channel !== "email") return refuse("Nothing was sent: only an email can carry copies.");
    cc = [...new Set(o.cc.map(lower))].filter((a) => a && a !== lower(to));
    if (cc.length > MAX_COPIES) return refuse(`Nothing was sent: a reply can be copied to at most ${MAX_COPIES} people.`);
    // A copy may only go to someone the customer put on the conversation. The desk cannot add strangers.
    const onIt = new Set<string>();
    for (const r of (await withAccount(accountId, (q) => q.query<{ cc: string[] | null }>(`SELECT cc FROM messages WHERE conversation_id = $1 AND sender = 'customer' AND cc IS NOT NULL`, [o.conversationId]))).rows) for (const a of r.cc ?? []) onIt.add(lower(a));
    const strangers = cc.filter((a) => !onIt.has(a));
    if (strangers.length) return refuse(`Nothing was sent: ${strangers[0]} is not on this conversation, so it cannot be copied.`);
  }

  if (o.channel !== "web") {
    let stopped: Awaited<ReturnType<typeof optedOut>>;
    try { stopped = await optedOut(accountId); } catch (e) {
      console.error(`[send-door] account ${accountId}: opt-outs could not be read, so NOTHING WAS SENT: ${(e as Error)?.message ?? e}`);
      return refuse(`Nothing was sent: ${OPT_OUTS_NOT_READ}.`, { notRead: true });
    }
    // The one message allowed to a person who has opted out is the single confirmation of that opt-out. The
    // send-once claim below keeps it to one per stop request.
    const confirming = o.approval.by === "standing" && o.approval.what === "stop_confirmation";
    const byPhone = channelByName(o.channel)?.addressKind === "phone";
    if (!confirming && (o.channel === "email" ? stopped.hasEmail(to) : byPhone ? stopped.hasLine(to) : false)) return refuse("Nothing was sent: this person has asked not to be contacted.");
    const plugin = channelByName(o.channel);
    if (plugin) {
      // A messaging channel: text, or a channel plug-in. The same checks for all of them.
      const address = plugin.addressKind === "phone" ? phoneKey(to) : lower(to);
      if (o.channel === "text") {
        const size = segmentsOf(body);
        if (size.parts > MAX_TEXT_SEGMENTS) return refuse(`Nothing was sent: this text would be cut into ${size.parts} parts. The most is ${MAX_TEXT_SEGMENTS}. Shorten it or send an email.`);
      }
      if (!confirming) {
        const facts = await withAccount(accountId, async (q) => ({
          agreed: await hasConsent(q, o.channel, address),
          stoppedHere: (await q.query(`SELECT 1 FROM channel_optouts WHERE channel = $1 AND address = $2`, [o.channel, address])).rows.length > 0 || await isSuppressed(q, accountId, o.channel, address),
          zone: plugin.addressKind === "phone" ? (await q.query<{ timezone: string | null }>(`SELECT timezone FROM customers WHERE phone = $1`, [address])).rows[0]?.timezone ?? null : null,
          s: (await q.query<{ quiet_start: string | null; quiet_end: string | null; timezone: string }>(`SELECT quiet_start, quiet_end, timezone FROM account_settings LIMIT 1`)).rows[0],
          lastIn: (await q.query<{ at: Date }>(`SELECT max(created_at) AS at FROM messages WHERE conversation_id = $1 AND sender = 'customer'`, [o.conversationId])).rows[0]?.at ?? null,
        }));
        if (facts.stoppedHere) return refuse("Nothing was sent: this person has asked not to be contacted.");
        if (!facts.agreed) return refuse(o.channel === "text" ? "Nothing was sent: there is no record that this person agreed to be texted." : `Nothing was sent: there is no record that this person agreed to be contacted on ${plugin.label}.`);
        const now = o.now ?? new Date();
        // Some providers only allow a free reply for a while after the customer last wrote.
        if (plugin.replyWindowHours && (!facts.lastIn || now.getTime() - new Date(facts.lastIn).getTime() > plugin.replyWindowHours * 3600_000))
          return refuse(`Nothing was sent: ${plugin.label} only allows a reply within ${plugin.replyWindowHours} hours of the customer's last message, and that time has passed.`);
        const until = quietUntil(facts.s?.quiet_start, facts.s?.quiet_end, facts.zone ?? facts.s?.timezone, now);
        if (until) return refuse(`Nothing was sent: it is quiet hours for this customer. Messages can go again at ${until.toISOString()}. Use "Send at" to send it then.`, { quietUntil: until.toISOString() });
      }
    } else if (o.channel !== "email") {
      return refuse("Nothing was sent: there is no such channel.");
    }
    if (o.channel === "email") {
      const bounced = new Set((await withAccount(accountId, (q) => q.query<{ email: string }>(`SELECT lower(email) AS email FROM customers WHERE email_bounced AND email IS NOT NULL`))).rows.map((r) => r.email));
      if (bounced.has(lower(to))) return refuse("Nothing was sent: mail to this address has bounced. Check the address with the customer another way.");
      // A copy to someone who opted out or bounced is left off, and the person is told.
      for (const a of cc) if (stopped.hasEmail(a) || bounced.has(a)) droppedCopies.push(a);
      cc = cc.filter((a) => !droppedCopies.includes(a));
    }
  }

  const claim = await claimSend(accountId, o.channel, to, body, o.inReplyTo, userId);
  if (!claim.ok) {
    if (claim.reason === "no-ledger") return refuse("Nothing was sent: it could not be checked whether this already went.");
    const told = skippedOutcome(claim, o.channel);
    await audit(accountId, actor, "send_skipped_duplicate", o.conversationId, { channel: o.channel, why: told.why });
    return { sent: false, already: told.ok, refused: told.why, ...(claim.went ? { went: true as const, id: claim.providerId ?? undefined } : {}) };
  }

  // A reply typed into a web chat does not leave the machine: the visitor's page reads it from the conversation.
  if (o.channel === "web") {
    await settleSend(accountId, claim.id, { sent: true, providerId: "web" });
    await audit(accountId, actor, "sent", o.conversationId, { channel: "web", draftId });
    return { sent: true, carrier: "web" };
  }

  let headers: Record<string, string> | undefined, attachments: OutFile[] | undefined, mediaUrls: string[] | undefined;
  if (o.channel !== "email" && draftId) {
    // Pictures on a text: the carrier fetches each from a signed link that names one file and stops working after an hour.
    const pics = (await withAccount(accountId, (q) => q.query<{ id: number; filename: string; mime: string; content: Uint8Array }>(`SELECT id, filename, mime, content FROM attachments WHERE draft_id = $1 ORDER BY id`, [draftId]))).rows;
    if (pics.length) {
      mediaUrls = pics.map((f) => `${ENV.publicUrl.replace(/\/$/, "")}/api/public/media/${signToken("media", accountId, `${f.id}:${Date.now() + 3600_000}`)}`);
      attachments = pics.map((f) => ({ filename: f.filename, mime: f.mime, content: Buffer.from(f.content) }));
    }
  }
  if (o.channel === "email") {
    headers = await emailHeaders(accountId, o.conversationId, to);
    if (draftId) {
      const files = (await withAccount(accountId, (q) => q.query<{ filename: string; mime: string; content: Uint8Array }>(`SELECT filename, mime, content FROM attachments WHERE draft_id = $1 ORDER BY id`, [draftId]))).rows;
      if (files.length) attachments = files.map((f) => ({ filename: f.filename, mime: f.mime, content: Buffer.from(f.content) }));
    }
  }
  const carrier = await carrierForAccount(accountId, o.channel);
  let res: Awaited<ReturnType<typeof carrier.send>>;
  try {
    res = await carrier.send({ accountId, channel: o.channel, to, subject: o.subject, body, fromName: o.account.name, fromLine: o.account.text_line, ...(cc.length ? { cc } : {}), ...(headers ? { headers } : {}), ...(attachments ? { attachments } : {}), ...(mediaUrls ? { mediaUrls } : {}) });
  } catch (e) {
    // No answer from the carrier: it may or may not have gone. The claim stays, so it is never sent again by itself.
    await audit(accountId, actor, "send_failed", o.conversationId, { channel: o.channel, carrier: carrier.name, error: (e as Error)?.message ?? String(e) });
    return { sent: false, refused: "The carrier did not answer, so it may or may not have gone. It will not be sent again by itself.", carrier: carrier.name };
  }
  if (!res.ok) {
    if (res.refusal) await settleSend(accountId, claim.id, { sent: false });
    await audit(accountId, actor, "send_failed", o.conversationId, { channel: o.channel, carrier: carrier.name, error: res.error });
    return { sent: false, refused: `The carrier refused it: ${res.error ?? "no reason given"}.`, carrier: carrier.name };
  }
  await settleSend(accountId, claim.id, { sent: true, providerId: res.id });
  for (const a of res.notCopied ?? []) { droppedCopies.push(lower(a)); cc = cc.filter((x) => x !== lower(a)); }
  // Remember our own mail's id, so the customer's reply finds this ticket and our mail coming back is seen as a loop.
  if (headers) await withAccount(accountId, (q) => q.query(`INSERT INTO email_ids (account_id, conversation_id, message_id, direction) VALUES ($1,$2,$3,'out') ON CONFLICT DO NOTHING`, [accountId, o.conversationId, headers!["Message-ID"]]));
  await audit(accountId, actor, "sent", o.conversationId, { channel: o.channel, carrier: carrier.name, draftId, id: res.id, ...(cc.length ? { cc } : {}), ...(droppedCopies.length ? { droppedCopies } : {}), ...(attachments ? { files: attachments.length } : {}), ...(o.approval.by === "standing" ? { standing: o.approval.what } : {}) });
  return { sent: true, carrier: carrier.name, id: res.id, ...(droppedCopies.length ? { droppedCopies } : {}) };
}
