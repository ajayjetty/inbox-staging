/**
 * WHO HAS ASKED NOT TO BE CONTACTED. Read strictly: if the read fails, the caller sends nothing. It is never "nobody has".
 * Carried over from the parent engine; the stop words follow it, and the plain-language list is new.
 */
import { withAccount, type Q } from "./db";
import { phoneKey } from "./phone";
import { auditIn } from "./audit";

export const OPT_OUTS_NOT_READ = "who has asked not to be contacted could not be read just now";

const addressKey = (v: unknown): string => (typeof v === "string" ? v : "").trim().toLowerCase();

/** For tests: make the next opt-out read fail, to prove that a failed read sends nothing. */
let failNextRead = false;
export function failNextOptOutReadForTests(): void { failNextRead = true; }

export async function optedOut(accountId: number): Promise<{ hasEmail(v: unknown): boolean; hasLine(v: unknown): boolean }> {
  if (failNextRead) { failNextRead = false; throw new Error("the opt-out read failed (test)"); }
  const rows = (await withAccount(accountId, (q) => q.query<{ email: string | null; phone: string | null; opt_out_email: boolean; opt_out_text: boolean }>(
    `SELECT email, phone, opt_out_email, opt_out_text FROM customers WHERE opt_out_email OR opt_out_text`))).rows;
  const emails = new Set<string>(), lines = new Set<string>();
  for (const c of rows) {
    if (c.opt_out_email && addressKey(c.email)) emails.add(addressKey(c.email));
    if (c.opt_out_text && phoneKey(c.phone)) lines.add(phoneKey(c.phone));
  }
  // An address whose owner's data was deleted on request keeps a one-way mark if they had opted out. It still counts.
  const { suppressed } = await import("./privacy");
  const marks = await withAccount(accountId, (q) => suppressed(q, accountId));
  return { hasEmail: (v) => emails.has(addressKey(v)) || marks.hasEmail(v), hasLine: (v) => { const k = phoneKey(v as string); return (!!k && lines.has(k)) || marks.hasLine(v); } };
}

/** A whole message that is one of the standard stop words. */
export const isStopWord = (body: string): boolean => /^\s*(stop|stopall|unsubscribe|cancel|end|quit|revoke|opt[\s-]?out)\s*[.!]?\s*$/i.test(body);

/**
 * A plain-language request to stop. People do not have to use a keyword. This list is deliberately narrow: it catches
 * clear requests. Anything it misses still reaches a person, who can mark the customer as opted out by hand.
 */
const PLAIN_STOP = [
  /\b(please\s+)?(stop|quit)\s+(texting|messaging|emailing|contacting|sending|writing)\b/i,
  /\bdo\s*n[o']?t\s+(text|message|email|contact|write\s+to)\s+me\b/i,
  /\b(take|remove)\s+me\s+off\b/i,
  /\bremove\s+(me|my\s+(number|email|address))\b/i,
  /\bunsubscribe\s+me\b/i,
  /\bno\s+more\s+(texts|messages|emails)\b/i,
  /\bleave\s+me\s+alone\b/i,
  /\bi\s+(want|wish)\s+to\s+(opt\s*out|unsubscribe)\b/i,
];
export function isOptOutRequest(body: string): boolean {
  const text = String(body ?? "").trim();
  if (!text) return false;
  if (isStopWord(text)) return true;
  return text.length <= 300 && PLAIN_STOP.some((r) => r.test(text));
}

/** Record an opt-out for one channel. Makes the customer row if the sender is new, so the opt-out is never lost. */
export async function recordOptOut(q: Q, accountId: number, channel: "email" | "text", address: string, conversationId: number | null, words: string): Promise<void> {
  if (channel === "email") {
    const email = addressKey(address);
    await q.query(`INSERT INTO customers (account_id, email, opt_out_email) VALUES ($1,$2,true)
      ON CONFLICT (account_id, lower(email)) WHERE email IS NOT NULL DO UPDATE SET opt_out_email = true`, [accountId, email]);
  } else {
    const phone = phoneKey(address);
    await q.query(`INSERT INTO customers (account_id, phone, opt_out_text) VALUES ($1,$2,true)
      ON CONFLICT (account_id, phone) WHERE phone IS NOT NULL DO UPDATE SET opt_out_text = true`, [accountId, phone]);
  }
  const { revokeConsent } = await import("./texting");
  await revokeConsent(q, accountId, channel, channel === "email" ? addressKey(address) : phoneKey(address), `They asked to stop: ${words.slice(0, 120)}`);
  await auditIn(q, accountId, { kind: "customer" }, "opted_out", conversationId, { channel, words: words.slice(0, 200) });
}
