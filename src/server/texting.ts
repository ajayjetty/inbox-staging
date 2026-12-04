/**
 * Texting people lawfully: a record of how each person agreed to be texted, opting back in, quiet hours in the
 * customer's own time, and how long a text is. None of this is legal advice; see docs/texting.md for the rules it
 * follows and where they are published.
 */
import { withAccount, type Q } from "./db";
import { auditIn } from "./audit";
import { localParts, safeZone, zonedToUtc } from "./hours";
import { phoneKey } from "./phone";
import type { Staff } from "./auth";

/** Record that a person agreed to be contacted on a channel: how, in what words, and who wrote it down. */
export async function recordConsent(q: Q, accountId: number, channel: string, address: string, how: string, words: string | null, recordedBy: string): Promise<number> {
  const id = (await q.query<{ id: number }>(`INSERT INTO consents (account_id, channel, address, how, words, recorded_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
    [accountId, channel, address, how.slice(0, 200), words ? words.slice(0, 500) : null, recordedBy])).rows[0].id;
  await auditIn(q, accountId, recordedBy === "customer" ? { kind: "customer" } : { kind: "system" }, "consent_recorded", null, { channel, how });
  return id;
}
/** A person who writes to us first has agreed to be answered there. Recorded once per address, unless revoked. */
export async function consentByWriting(q: Q, accountId: number, channel: string, address: string, words: string): Promise<void> {
  if ((await q.query(`SELECT 1 FROM consents WHERE channel = $1 AND address = $2 AND revoked_at IS NULL LIMIT 1`, [channel, address])).rows.length) return;
  await recordConsent(q, accountId, channel, address, "They wrote to us first on this channel", words, "customer");
}
export async function revokeConsent(q: Q, accountId: number, channel: string, address: string, how: string): Promise<void> {
  const done = await q.query(`UPDATE consents SET revoked_at = now(), revoked_how = $3 WHERE channel = $1 AND address = $2 AND revoked_at IS NULL RETURNING id`, [channel, address, how.slice(0, 200)]);
  if (done.rows.length) await auditIn(q, accountId, { kind: "customer" }, "consent_revoked", null, { channel, how });
}
export async function hasConsent(q: Q, channel: string, address: string): Promise<boolean> {
  return (await q.query(`SELECT 1 FROM consents WHERE channel = $1 AND address = $2 AND revoked_at IS NULL LIMIT 1`, [channel, address])).rows.length > 0;
}
export async function consentsFor(staff: Staff, address: string) {
  const key = address.includes("@") ? address.toLowerCase() : phoneKey(address);
  return (await withAccount(staff.accountId, (q) => q.query(`SELECT id, channel, address, how, words, recorded_by, given_at, revoked_at, revoked_how FROM consents WHERE address = $1 ORDER BY id`, [key]))).rows;
}

/** A whole message that asks to be texted again. These are the words carriers use. */
export const isStartWord = (body: string): boolean => /^\s*(start|unstop|subscribe|opt[\s-]?in|resume)\s*[.!]?\s*$/i.test(body);

/** A customer opts back in by texting START. The opt-out is lifted and a new consent is written with their word. */
export async function optBackIn(q: Q, accountId: number, phone: string, words: string, conversationId: number | null, channel = "text"): Promise<boolean> {
  const line = phoneKey(phone);
  const was = (await q.query(`UPDATE customers SET opt_out_text = false WHERE phone = $1 AND opt_out_text RETURNING id`, [line])).rows.length > 0;
  // Someone erased after opting out left a mark behind. Asking again lifts that too.
  const { liftSuppression } = await import("./privacy");
  const marked = await liftSuppression(q, accountId, "text", line);
  await recordConsent(q, accountId, channel, line, "They texted a word that asks to be texted again", words, "customer");
  if (was || marked) await auditIn(q, accountId, { kind: "customer" }, "opted_back_in", conversationId, { channel });
  return was || marked;
}

/** Everyone who has asked not to be contacted, on any channel, for the opt-out view. */
export async function optOutList(staff: Staff) {
  return (await withAccount(staff.accountId, (q) => q.query(`
    SELECT c.id, c.name, c.email, c.phone, c.opt_out_email, c.opt_out_text, c.email_bounced,
      (SELECT max(a.at) FROM audit a WHERE a.action = 'opted_out' AND (a.detail->>'words') IS NOT NULL AND a.conversation_id IN (SELECT id FROM conversations v WHERE v.customer_id = c.id)) AS at
    FROM customers c WHERE c.opt_out_email OR c.opt_out_text ORDER BY c.id DESC`))).rows;
}

/**
 * A person on the team marks a customer as opted out (they said so on the phone, say). Staff can always opt someone
 * out. Staff can NOT opt someone back in: that has to come from the customer.
 */
export async function optOutByHand(staff: Staff, customerId: number, channel: "email" | "text", note: string): Promise<{ ok: boolean; why?: string }> {
  const why = String(note ?? "").trim().slice(0, 300);
  if (!why) return { ok: false, why: "Say how you know they want this (for example: asked on the phone on Tuesday)." };
  return withAccount(staff.accountId, async (q) => {
    const c = (await q.query(`SELECT email, phone FROM customers WHERE id = $1`, [customerId])).rows[0];
    if (!c) return { ok: false, why: "There is no such customer." };
    const address = channel === "email" ? c.email : c.phone;
    if (!address) return { ok: false, why: `This customer has no ${channel === "email" ? "email address" : "phone number"} on file.` };
    await q.query(`UPDATE customers SET ${channel === "email" ? "opt_out_email" : "opt_out_text"} = true WHERE id = $1`, [customerId]);
    await revokeConsent(q, staff.accountId, channel, address, `Marked by ${staff.name}: ${why}`);
    await auditIn(q, staff.accountId, { kind: "person", userId: staff.userId }, "opted_out", null, { channel, by: "hand", words: why, customerId });
    return { ok: true };
  });
}

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
export const validQuiet = (start: unknown, end: unknown): boolean => HHMM.test(String(start)) && HHMM.test(String(end)) && start !== end;

/**
 * Quiet hours: texts are not sent between `start` and `end` in the customer's own time zone (the account's zone when
 * the customer's is not known). Returns null when it is fine to text now, or the instant the quiet time ends.
 */
export function quietUntil(start: string | null | undefined, end: string | null | undefined, tz: string | null | undefined, now: Date): Date | null {
  if (!validQuiet(start, end)) return null;
  const zone = safeZone(tz);
  const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
  const s = toMin(start!), e = toMin(end!), p = localParts(now, zone);
  const overnight = s > e;
  const inQuiet = overnight ? p.minutes >= s || p.minutes < e : p.minutes >= s && p.minutes < e;
  if (!inQuiet) return null;
  // Quiet time that began yesterday evening ends today; one that began today ends today, or tomorrow if it runs overnight.
  const endsTomorrow = overnight && p.minutes >= s;
  const [y, m, d] = p.date.split("-").map(Number);
  const date = endsTomorrow ? new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10) : p.date;
  return zonedToUtc(date, end!, zone);
}

const GSM7 = "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà";
const GSM7_EXT = "^{}\\[~]|€";
export const MAX_TEXT_SEGMENTS = 10;

/**
 * How a text will be cut up by the phone network. Plain letters fit 160 to a part (153 when there are several
 * parts). One character outside the basic set, such as an emoji or a curly quote, drops that to 70 (67).
 */
export function segmentsOf(text: string): { encoding: "basic" | "unicode"; characters: number; parts: number; perPart: number; unusual: string[] } {
  const chars = Array.from(String(text ?? ""));
  const unusual = [...new Set(chars.filter((c) => !GSM7.includes(c) && !GSM7_EXT.includes(c)))];
  if (unusual.length) {
    const units = String(text ?? "").length; // UTF-16 units: an emoji counts as two.
    const parts = units <= 70 ? (units ? 1 : 0) : Math.ceil(units / 67);
    return { encoding: "unicode", characters: units, parts, perPart: parts > 1 ? 67 : 70, unusual: unusual.slice(0, 10) };
  }
  const units = chars.reduce((n, c) => n + (GSM7_EXT.includes(c) ? 2 : 1), 0);
  const parts = units <= 160 ? (units ? 1 : 0) : Math.ceil(units / 153);
  return { encoding: "basic", characters: units, parts, perPart: parts > 1 ? 153 : 160, unusual: [] };
}
