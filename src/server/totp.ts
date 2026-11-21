/** Two-step sign-in codes: the standard time-based one-time codes that authenticator apps make (RFC 6238). */
import crypto from "node:crypto";

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export function base32(buf: Buffer): string {
  let bits = 0, value = 0, out = "";
  for (const b of buf) { value = (value << 8) | b; bits += 8; while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; } }
  return bits ? out + B32[(value << (5 - bits)) & 31] : out;
}
export function fromBase32(text: string): Buffer {
  let bits = 0, value = 0; const out: number[] = [];
  for (const ch of text.toUpperCase().replace(/[^A-Z2-7]/g, "")) { value = (value << 5) | B32.indexOf(ch); bits += 5; if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; } }
  return Buffer.from(out);
}
export const newSecret = (): string => base32(crypto.randomBytes(20));
export const stepOf = (now = Date.now()): number => Math.floor(now / 30_000);

export function codeAt(secret: string, step: number): string {
  const counter = Buffer.alloc(8); counter.writeBigUInt64BE(BigInt(step));
  const mac = crypto.createHmac("sha1", fromBase32(secret)).update(counter).digest();
  const at = mac[mac.length - 1] & 15;
  return String(((mac.readUInt32BE(at) & 0x7fffffff) % 1_000_000)).padStart(6, "0");
}
/**
 * Check a code. The step before and after are accepted, for clocks that are a little off. Returns the step the code
 * belongs to, so the caller can refuse the same code a second time; null when the code is wrong.
 */
export function checkCode(secret: string, code: string, now = Date.now(), lastStep: number | null = null): number | null {
  const given = String(code ?? "").replace(/\s+/g, "");
  if (!/^\d{6}$/.test(given)) return null;
  for (const step of [stepOf(now), stepOf(now) - 1, stepOf(now) + 1]) {
    const want = codeAt(secret, step);
    if (crypto.timingSafeEqual(Buffer.from(given), Buffer.from(want))) return lastStep != null && step <= lastStep ? null : step;
  }
  return null;
}
export const otpauthUrl = (secret: string, email: string, issuer = "Inbox"): string => `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(email)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&digits=6&period=30`;
export const newRecoveryCodes = (): string[] => Array.from({ length: 8 }, () => crypto.randomBytes(5).toString("hex"));
export const recoveryHash = (code: string): string => crypto.createHash("sha256").update(`recovery:${String(code).trim().toLowerCase()}`).digest("hex");
