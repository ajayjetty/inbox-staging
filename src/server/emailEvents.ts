/**
 * Things that happen to mail after it leaves: a bounce, a spam complaint, a one-click unsubscribe. And the one mail
 * that may go without a press of Send: the acknowledgement, which needs a standing yes for its exact words.
 */
import { withAccount, type Q } from "./db";
import { audit, auditIn } from "./audit";
import { addMessage } from "./conversations";
import { bareAddress, replySubject } from "./emailAddress";
import { recordOptOut } from "./optOuts";
import { sendToCustomer } from "./sendDoor";
import type { Staff } from "./auth";

/** A hard bounce: the address does not work. Later sends to it are refused at the door. */
export async function recordBounce(q: Q, accountId: number, email: string, reason: string, conversationId: number | null): Promise<void> {
  const address = bareAddress(email);
  if (!address.includes("@")) return;
  await q.query(`INSERT INTO customers (account_id, email, email_bounced, bounce_reason) VALUES ($1,$2,true,$3)
    ON CONFLICT (account_id, lower(email)) WHERE email IS NOT NULL DO UPDATE SET email_bounced = true, bounce_reason = excluded.bounce_reason`, [accountId, address, reason.slice(0, 300)]);
  const conv = conversationId ?? (await q.query<{ id: number }>(`SELECT id FROM conversations WHERE channel = 'email' AND visitor_email = $1 ORDER BY last_message_at DESC LIMIT 1`, [address])).rows[0]?.id ?? null;
  if (conv) {
    await addMessage(q, { id: conv, account_id: accountId }, "system", `Mail to ${address} bounced: ${reason.slice(0, 200)}. Nothing more will be sent to this address until it is cleared.`);
    await q.query(`UPDATE conversations SET needs_person = true WHERE id = $1`, [conv]);
  }
  await auditIn(q, accountId, { kind: "system" }, "bounced", conv, { email: address, reason: reason.slice(0, 200) });
}

export async function clearBounce(staff: Staff, customerId: number): Promise<{ ok: boolean }> {
  return { ok: (await withAccount(staff.accountId, (q) => q.query(`UPDATE customers SET email_bounced = false, bounce_reason = NULL WHERE id = $1 RETURNING id`, [customerId]))).rows.length > 0 };
}

/**
 * Read a delivery failure report (the mail a mail system sends back). Returns the address that failed when the
 * report says the failure is permanent (a 5.x.x status). A temporary failure (4.x.x) is not a bounce.
 */
export function bounceIn(mail: { from: string; subject?: string; text?: string }): { email: string; reason: string } | null {
  const from = bareAddress(mail.from), local = from.split("@")[0] ?? "";
  if (!/^(mailer-daemon|postmaster)$/i.test(local)) return null;
  const text = String(mail.text ?? "");
  const status = /^Status:\s*([245])\.(\d+)\.(\d+)/im.exec(text);
  if (status && status[1] !== "5") return null;
  const who = /^(?:Final-Recipient|Original-Recipient):\s*(?:rfc822;)?\s*<?([^\s<>;]+@[^\s<>;]+)>?/im.exec(text)?.[1]
    ?? /(?:could not be delivered to|delivery to the following recipient failed[^:]*:|failed permanently:)\s*<?([^\s<>;]+@[^\s<>;]+)>?/i.exec(text)?.[1];
  if (!who) return null;
  if (!status && !/(permanent|does not exist|unknown user|no such user|address rejected|user unknown|mailbox unavailable|550)/i.test(text)) return null;
  const diag = /^Diagnostic-Code:\s*(.+)$/im.exec(text)?.[1]?.trim();
  return { email: bareAddress(who), reason: diag || (status ? `status ${status[1]}.${status[2]}.${status[3]}` : "the address was rejected") };
}

/** A report from a mail service: a bounce or a spam complaint. A complaint is treated as a request to stop. */
export async function takeEmailEvent(accountId: number, ev: { type?: string; email?: string; reason?: string; permanent?: boolean }): Promise<{ ok: boolean; did?: string }> {
  const email = bareAddress(ev.email);
  if (!email.includes("@")) return { ok: false };
  if (ev.type === "bounced") {
    if (ev.permanent === false) return { ok: true, did: "a temporary failure, nothing recorded" };
    await withAccount(accountId, (q) => recordBounce(q, accountId, email, ev.reason || "the address was rejected", null));
    return { ok: true, did: "bounce recorded" };
  }
  if (ev.type === "complained") {
    await withAccount(accountId, (q) => recordOptOut(q, accountId, "email", email, null, "marked our mail as spam"));
    return { ok: true, did: "opted out" };
  }
  return { ok: false };
}

/** One-click unsubscribe. The link is signed, so it can only opt out the address it was made for. */
export async function unsubscribe(accountId: number, email: string): Promise<void> {
  await withAccount(accountId, async (q) => {
    await recordOptOut(q, accountId, "email", email, null, "pressed unsubscribe");
    await auditIn(q, accountId, { kind: "customer" }, "unsubscribed", null, { email });
  });
}

/**
 * The acknowledgement ("we got your message"). A person approves its exact words once; that is a standing yes. If
 * the words are changed, the yes is cleared and must be given again.
 */
export async function setAcknowledgement(staff: Staff, text: string | null, approve: boolean): Promise<{ ok: boolean; why?: string; approved: boolean; text: string | null }> {
  const body = String(text ?? "").replace(/\r\n/g, "\n").trim().slice(0, 1000) || null;
  return withAccount(staff.accountId, async (q) => {
    const had = (await q.query(`SELECT ack_text FROM account_settings LIMIT 1`)).rows[0];
    const yes = approve && !!body;
    await q.query(`INSERT INTO account_settings (account_id, ack_text, ack_approved_by, ack_approved_at) VALUES ($1,$2,$3,$4)
      ON CONFLICT (account_id) DO UPDATE SET ack_text = excluded.ack_text, ack_approved_by = excluded.ack_approved_by, ack_approved_at = excluded.ack_approved_at`,
      [staff.accountId, body, yes ? staff.userId : null, yes ? new Date() : null]);
    await auditIn(q, staff.accountId, { kind: "person", userId: staff.userId }, "ack_approved", null, { approved: yes, changed: (had?.ack_text ?? null) !== body });
    return { ok: true, approved: yes, text: body };
  });
}

/** Send the acknowledgement for a new email ticket, if a standing yes is on record. Once per ticket. */
export async function sendAcknowledgement(account: { id: number; name: string }, conversationId: number): Promise<boolean> {
  const ctx = await withAccount(account.id, async (q) => {
    const s = (await q.query(`SELECT ack_text, ack_approved_by FROM account_settings LIMIT 1`)).rows[0];
    if (!s?.ack_text || !s.ack_approved_by) return null;
    const c = (await q.query(`SELECT id, channel, visitor_email, subject FROM conversations WHERE id = $1`, [conversationId])).rows[0];
    if (!c || c.channel !== "email" || !c.visitor_email) return null;
    if ((await q.query(`SELECT 1 FROM audit WHERE conversation_id = $1 AND action = 'ack_sent'`, [conversationId])).rows.length) return null;
    return { text: s.ack_text as string, c };
  });
  if (!ctx) return false;
  const res = await sendToCustomer({ account, approval: { by: "standing", what: "acknowledgement" }, channel: "email", to: ctx.c.visitor_email, body: ctx.text, conversationId, inReplyTo: null, subject: replySubject(ctx.c.subject, account.name) });
  if (!res.sent) return false;
  await withAccount(account.id, (q) => addMessage(q, { id: conversationId, account_id: account.id }, "system", `Acknowledgement sent: "${ctx.text.slice(0, 200)}"`));
  await audit(account.id, { kind: "system" }, "ack_sent", conversationId, {});
  return true;
}

/** The one confirmation a person may get after asking us to stop texting. Its words need a standing yes, like the acknowledgement. */
export async function setStopConfirmation(staff: Staff, text: string | null, approve: boolean): Promise<{ ok: boolean; approved: boolean; text: string | null }> {
  const body = String(text ?? "").replace(/\r\n/g, "\n").trim().slice(0, 300) || null;
  return withAccount(staff.accountId, async (q) => {
    const yes = approve && !!body;
    await q.query(`INSERT INTO account_settings (account_id, stop_text, stop_approved_by, stop_approved_at) VALUES ($1,$2,$3,$4)
      ON CONFLICT (account_id) DO UPDATE SET stop_text = excluded.stop_text, stop_approved_by = excluded.stop_approved_by, stop_approved_at = excluded.stop_approved_at`,
      [staff.accountId, body, yes ? staff.userId : null, yes ? new Date() : null]);
    await auditIn(q, staff.accountId, { kind: "person", userId: staff.userId }, "stop_confirmation_approved", null, { approved: yes });
    return { ok: true, approved: yes, text: body };
  });
}

export async function sendStopConfirmation(account: { id: number; name: string; text_line?: string | null }, conversationId: number, to: string, stopMessageId: number | null): Promise<boolean> {
  const text = (await withAccount(account.id, (q) => q.query<{ stop_text: string | null; stop_approved_by: number | null }>(`SELECT stop_text, stop_approved_by FROM account_settings LIMIT 1`))).rows[0];
  if (!text?.stop_text || !text.stop_approved_by || stopMessageId == null) return false;
  const res = await sendToCustomer({ account, approval: { by: "standing", what: "stop_confirmation" }, channel: "text", to, body: text.stop_text, conversationId, inReplyTo: stopMessageId });
  if (!res.sent) return false;
  await audit(account.id, { kind: "system" }, "stop_confirmed", conversationId, {});
  return true;
}
