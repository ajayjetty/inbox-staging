/**
 * The forwarding address of an account, and reading mail headers. An account's address carries a signature, so nobody
 * can post mail into an account by guessing a number. Carried over from the parent engine's email inbox.
 */
import crypto from "node:crypto";
import { ENV } from "./env";

function sigFor(accountId: number, secret = ENV.secret): string {
  return crypto.createHmac("sha256", secret).update(`inbox:${accountId}`).digest("hex").slice(0, 10);
}
function slugOf(name: string | null | undefined): string {
  const s = (name ?? "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 24);
  return s.replace(/-+$/g, "") || "inbox";
}
export function inboxAddressFor(account: { id: number; name?: string | null }, domain = ENV.inboundEmailDomain, secret = ENV.secret): string {
  return `${slugOf(account.name)}.${account.id}.${sigFor(account.id, secret)}@${domain}`;
}
export function bareAddress(s: string | null | undefined): string {
  const raw = String(s ?? "").trim();
  const lt = raw.lastIndexOf("<"), gt = raw.lastIndexOf(">");
  return (lt >= 0 && gt > lt ? raw.slice(lt + 1, gt) : raw).trim().toLowerCase();
}
export function displayName(s: string | null | undefined): string | null {
  const raw = String(s ?? "").trim();
  const lt = raw.lastIndexOf("<");
  if (lt <= 0) return null;
  return raw.slice(0, lt).trim().replace(/^"(.*)"$/, "$1").trim() || null;
}
export function accountIdFromAddress(address: string, domain = ENV.inboundEmailDomain, secret = ENV.secret): number | null {
  const addr = bareAddress(address);
  const at = addr.lastIndexOf("@");
  if (at < 0 || addr.slice(at + 1) !== domain) return null;
  const parts = addr.slice(0, at).split(".");
  if (parts.length < 3) return null;
  const sig = parts[parts.length - 1];
  const id = Number(parts[parts.length - 2]);
  if (!Number.isInteger(id) || id <= 0) return null;
  const want = sigFor(id, secret);
  if (sig.length !== want.length) return null;
  return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want)) ? id : null;
}
export function accountOf(addresses: Array<string | null | undefined>): number | null {
  for (const a of addresses) { const id = a ? accountIdFromAddress(a) : null; if (id) return id; }
  return null;
}

const NO_REPLY_LOCALS = ["noreply", "no-reply", "donotreply", "do-not-reply", "mailer-daemon", "postmaster"];
/** Why a mail should get no draft (automatic mail, lists, no-reply senders), or null when a person wrote it. */
export function whyNotAnswered(input: { from: string; headers?: Record<string, unknown> | null; domain?: string }): string | null {
  const from = bareAddress(input.from);
  if (!from || !from.includes("@")) return "no sender";
  const h = (k: string) => { const v = input.headers?.[k]; return typeof v === "string" ? v.trim().toLowerCase() : Array.isArray(v) ? String(v[0] ?? "").trim().toLowerCase() : ""; };
  const auto = h("auto-submitted");
  if (auto && auto !== "no") return "automatic mail (Auto-Submitted)";
  if (["bulk", "junk", "list", "auto_reply"].includes(h("precedence"))) return "bulk mail (Precedence)";
  if (h("list-id") || h("list-unsubscribe")) return "a mailing list";
  if (h("x-autoreply") || h("x-autorespond")) return "an autoreply";
  if (h("x-inbox-loop") || h("x-loop")) return "our own mail came back (a mail loop)";
  const local = from.slice(0, from.indexOf("@"));
  if (NO_REPLY_LOCALS.some((n) => local === n || local.startsWith(`${n}+`) || local.startsWith(`${n}.`))) return "a no-reply sender";
  const domain = input.domain ?? ENV.inboundEmailDomain;
  if (domain && from.endsWith(`@${domain}`)) return "our own address";
  return null;
}
export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|li|tr|h\d)>/gi, "\n").replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, "\n\n").trim();
}
/** A stable key for a sender, so the same address always lands in the same conversation. */
export function senderKey(address: string): string {
  return crypto.createHash("sha256").update(bareAddress(address)).digest("base64url").slice(0, 43);
}
export function replySubject(subject: string | null | undefined, businessName: string): string {
  const s = String(subject ?? "").trim();
  if (!s) return `Your message to ${businessName}`;
  return /^re:/i.test(s) ? s : `Re: ${s}`;
}
/** The signature a mail forwarder must put on its post: HMAC-SHA256 of the raw body with the install's secret. */
/** How old a signed post may be. Older than this, it is refused: a post that was captured cannot be sent again later. */
export const SIGNED_POST_MAX_AGE_MS = 5 * 60_000;
/**
 * The signature on a post to the inbound mail addresses: HMAC-SHA256 of the time (milliseconds), a full stop, and the
 * exact bytes of the body. The same scheme the connector uses for its own calls out (see connector.ts).
 */
export function signBody(raw: string | Buffer, time: string | number = Date.now(), secret = ENV.secret): string {
  return crypto.createHmac("sha256", secret).update(`${time}.`).update(raw).digest("hex");
}
/** The two headers a forwarder sends. */
export function signedPostHeaders(raw: string | Buffer, now = Date.now(), secret = ENV.secret): Record<string, string> {
  return { "x-inbox-time": String(now), "x-inbox-signature": signBody(raw, now, secret) };
}
export function bodySignatureOk(raw: string | Buffer, given: unknown, time: unknown, now = Date.now(), secret = ENV.secret): boolean {
  if (typeof given !== "string" || !given || typeof time !== "string" || !/^\d{10,16}$/.test(time)) return false;
  if (Math.abs(now - Number(time)) > SIGNED_POST_MAX_AGE_MS) return false;
  const want = signBody(raw, time, secret);
  return given.length === want.length && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(want));
}
