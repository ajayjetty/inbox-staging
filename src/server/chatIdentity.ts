/**
 * Telling the chat who a signed-in visitor is, safely.
 *
 * A name or email typed into a chat proves nothing: anyone can type anyone's. When the visitor is signed in on the
 * business's own site, that site's SERVER can vouch for them: it makes a short token, signed with a secret only it
 * and this desk know, and puts it on the chat script tag. The desk checks the signature. A token that was edited,
 * made with another secret, or has run out is refused, and the message with it is not filed.
 *
 * The secret must never be put in a web page. A token is made on the server, per visitor, and lasts a short time.
 */
import crypto from "node:crypto";
import { withAccount } from "./db";
import { auditIn } from "./audit";
import { decrypt, encrypt } from "./secrets";
import { ENV } from "./env";
import type { Staff } from "./auth";

export type Identity = { email: string; name: string | null; id: string | null; expires: Date };
export type IdentityCheck = { ok: true; identity: Identity; visitorKey: string } | { ok: false; why: string };
const MAX_LIFE_SECONDS = 7 * 86400;
const b64 = (b: Buffer | string) => Buffer.from(b).toString("base64url");
const sign = (secret: string, payload: string) => crypto.createHmac("sha256", secret).update(`v1.${payload}`).digest("base64url");

/** What the business's server does. Here for the tests and the docs example; the desk itself only checks tokens. */
export function makeIdentityToken(secret: string, who: { email: string; name?: string; id?: string }, lifeSeconds = 3600, now = Date.now()): string {
  const payload = b64(JSON.stringify({ email: who.email, name: who.name, id: who.id, exp: Math.floor(now / 1000) + lifeSeconds }));
  return `v1.${payload}.${sign(secret, payload)}`;
}

/** The conversation key of a checked visitor. It is made from the email, so the same person on another device gets the same chat, and it cannot be typed in by a browser (see `isVisitorKey`). */
export const identityVisitorKey = (accountId: number, email: string): string => `idv_${crypto.createHmac("sha256", ENV.secret).update(`chat-identity:${accountId}:${email}`).digest("base64url").slice(0, 40)}`;

export async function identitySecretState(staff: Staff): Promise<{ set: boolean; madeAt: string | null }> {
  const r = (await withAccount(staff.accountId, (q) => q.query(`SELECT identity_secret_enc, identity_secret_at FROM account_settings LIMIT 1`))).rows[0];
  return { set: !!r?.identity_secret_enc, madeAt: r?.identity_secret_at ? new Date(r.identity_secret_at).toISOString() : null };
}
/** Make (or replace) the secret. It is returned once. Replacing it ends every token made with the old one. */
export async function newIdentitySecret(staff: Staff): Promise<{ ok: boolean; secret: string }> {
  const secret = crypto.randomBytes(32).toString("base64url");
  await withAccount(staff.accountId, async (q) => {
    await q.query(`INSERT INTO account_settings (account_id, identity_secret_enc, identity_secret_at) VALUES ($1,$2,now()) ON CONFLICT (account_id) DO UPDATE SET identity_secret_enc = excluded.identity_secret_enc, identity_secret_at = now()`, [staff.accountId, encrypt(secret)]);
    await auditIn(q, staff.accountId, { kind: "person", userId: staff.userId }, "settings_saved", null, { chatIdentitySecret: "replaced" });
  });
  return { ok: true, secret };
}

export async function checkIdentityToken(accountId: number, token: unknown, now = Date.now()): Promise<IdentityCheck> {
  const no = (why: string): IdentityCheck => ({ ok: false, why });
  if (typeof token !== "string" || token.length > 2000) return no("The identity token could not be read.");
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== "v1" || !parts[1] || !parts[2]) return no("The identity token could not be read.");
  const enc = (await withAccount(accountId, (q) => q.query<{ identity_secret_enc: string | null }>(`SELECT identity_secret_enc FROM account_settings LIMIT 1`))).rows[0]?.identity_secret_enc;
  if (!enc) return no("This desk has not been set up to check who visitors are.");
  const want = Buffer.from(sign(decrypt(enc), parts[1])), got = Buffer.from(parts[2]);
  // The signature is checked before anything inside the token is read.
  if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) return no("The identity token is not signed by this business.");
  let p: { email?: unknown; name?: unknown; id?: unknown; exp?: unknown };
  try { p = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")); } catch { return no("The identity token could not be read."); }
  const exp = Number(p.exp), email = String(p.email ?? "").trim().toLowerCase();
  if (!Number.isFinite(exp) || exp * 1000 <= now) return no("The identity token has run out. Load the page again.");
  if (exp * 1000 > now + MAX_LIFE_SECONDS * 1000) return no("The identity token lasts too long. A token may last seven days at most.");
  if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(email) || email.length > 320) return no("The identity token has no email address in it.");
  return { ok: true, visitorKey: identityVisitorKey(accountId, email), identity: { email, name: typeof p.name === "string" && p.name.trim() ? p.name.trim().slice(0, 120) : null, id: p.id == null ? null : String(p.id).slice(0, 100), expires: new Date(exp * 1000) } };
}
