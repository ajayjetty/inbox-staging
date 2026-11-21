/** Secrets at rest (a mailbox password) are encrypted with a key made from INBOX_SECRET. Signed links use the same secret. */
import crypto from "node:crypto";
import { ENV } from "./env";

const key = (): Buffer => crypto.createHash("sha256").update(`inbox-secrets:${ENV.secret}`).digest();

export function encrypt(plain: string): string {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const body = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return `v1.${iv.toString("base64url")}.${c.getAuthTag().toString("base64url")}.${body.toString("base64url")}`;
}
export function decrypt(stored: string): string {
  const [v, iv, tag, body] = String(stored).split(".");
  if (v !== "v1" || !iv || !tag || !body) throw new Error("that secret could not be read");
  const d = crypto.createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"));
  d.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([d.update(Buffer.from(body, "base64url")), d.final()]).toString("utf8");
}

/** A link token that says "this account, this address", signed so it cannot be made up or changed. */
export function signToken(purpose: string, accountId: number, value: string): string {
  const payload = Buffer.from(JSON.stringify([accountId, value])).toString("base64url");
  const sig = crypto.createHmac("sha256", ENV.secret).update(`${purpose}:${payload}`).digest("base64url").slice(0, 32);
  return `${payload}.${sig}`;
}
export function readToken(purpose: string, token: unknown): { accountId: number; value: string } | null {
  const [payload, sig] = String(token ?? "").split(".");
  if (!payload || !sig) return null;
  const want = crypto.createHmac("sha256", ENV.secret).update(`${purpose}:${payload}`).digest("base64url").slice(0, 32);
  if (sig.length !== want.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want))) return null;
  try { const [accountId, value] = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")); return Number.isInteger(accountId) && typeof value === "string" ? { accountId, value } : null; } catch { return null; }
}
