/**
 * Sign-in for staff. Passwords are hashed with scrypt; a session is a random token whose hash is stored. A person
 * may have two-step sign-in. An account may limit how long an idle session lasts and which networks may sign in.
 * Every staff request passes `needStaff`, which also checks the person's role against the rule table in roles.ts.
 */
import crypto from "node:crypto";
import net from "node:net";
import type { NextFunction, Request, Response } from "express";
import { sys } from "./db";
import { refusal } from "./roles";
import { decrypt } from "./secrets";
import { checkCode, recoveryHash } from "./totp";

export type Staff = { userId: number; accountId: number; name: string; email: string; role: string; accountName: string; textLine: string | null };
export type Authed = Request & { staff: Staff };

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  return `scrypt$${salt}$${crypto.scryptSync(password, salt, 32).toString("hex")}`;
}
export function passwordOk(password: string, stored: string): boolean {
  const [kind, salt, hash] = String(stored).split("$");
  if (kind !== "scrypt" || !salt || !hash) return false;
  const got = crypto.scryptSync(password, salt, 32);
  const want = Buffer.from(hash, "hex");
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}
const tokenHash = (t: string): string => crypto.createHash("sha256").update(t).digest("hex");
export const COOKIE = "inbox_session";
export const SESSION_DAYS = 14;

/** An address as plain IPv4 where it is one ("::ffff:10.0.0.1" is 10.0.0.1). */
export const plainIp = (ip: string | null | undefined): string => String(ip ?? "").replace(/^::ffff:/i, "").trim();

/** Is this address inside one of the allowed networks? A network is an address, or an IPv4 range like 203.0.113.0/24. */
export function ipAllowed(ip: string | null | undefined, networks: string[] | null | undefined): boolean {
  const list = (networks ?? []).map((n) => n.trim()).filter(Boolean);
  if (!list.length) return true;
  const addr = plainIp(ip);
  if (!net.isIP(addr)) return false;
  const num = (a: string) => a.split(".").reduce((n, p) => (n << 8) + Number(p), 0) >>> 0;
  return list.some((n) => {
    const [base, bitsText] = n.split("/");
    if (bitsText === undefined) return plainIp(base) === addr;
    const bits = Number(bitsText);
    if (!net.isIPv4(base) || !net.isIPv4(addr) || !(bits >= 0 && bits <= 32)) return false;
    const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
    return (num(base) & mask) === (num(addr) & mask);
  });
}
/** Tidy a list of networks from a form. Anything that is not an address or an IPv4 range is dropped. */
export function cleanNetworks(raw: unknown): string[] {
  return (Array.isArray(raw) ? raw : []).map((x) => String(x).trim()).filter((n) => { const [b, bits] = n.split("/"); return bits === undefined ? net.isIP(b) !== 0 : net.isIPv4(b) && /^\d{1,2}$/.test(bits) && Number(bits) <= 32; }).slice(0, 50);
}

const toStaff = (u: Record<string, any>): Staff => ({ userId: u.id, accountId: u.account_id, name: u.name, email: u.email, role: u.role, accountName: u.account_name, textLine: u.text_line });
async function rulesOfAccount(accountId: number): Promise<{ idle_minutes: number | null; allowed_networks: string[] }> {
  return (await sys((q) => q.query<{ idle_minutes: number | null; allowed_networks: string[] }>(`SELECT idle_minutes, allowed_networks FROM account_settings WHERE account_id = $1`, [accountId]))).rows[0] ?? { idle_minutes: null, allowed_networks: [] };
}

export async function startSession(userId: number, accountId: number, ip: string | null): Promise<string> {
  const token = crypto.randomBytes(32).toString("base64url");
  await sys((q) => q.query(`INSERT INTO sessions (token_hash, user_id, account_id, expires_at, ip) VALUES ($1,$2,$3, now() + ($4 || ' days')::interval, $5)`, [tokenHash(token), userId, accountId, String(SESSION_DAYS), plainIp(ip) || null]));
  return token;
}

export type SignInResult = { token: string; staff: Staff } | { needCode: true } | { refused: string } | null;

/** Sign in with a password, and a two-step code if the person has that on. Null means the email and password do not match. */
const NOBODY_HASH = hashPassword(crypto.randomBytes(16).toString("hex"));
export async function signIn(email: string, password: string, code?: string, ip: string | null = null): Promise<SignInResult> {
  const u = (await sys((q) => q.query(`SELECT u.*, a.name AS account_name, a.text_line, (SELECT required FROM sso_configs s WHERE s.account_id = u.account_id) AS sso_required
    FROM users u JOIN accounts a ON a.id = u.account_id WHERE lower(u.email) = lower($1)`, [email.trim()]))).rows[0];
  // The password check runs even when nobody has that email, so the time taken does not say whether an address is known.
  const right = passwordOk(password, u?.password_hash ?? NOBODY_HASH);
  if (!u || !u.active || !right) return null;
  if (u.sso_required) return { refused: "This account signs in through its own sign-in system. Use that instead of a password." };
  if (!ipAllowed(ip, (await rulesOfAccount(u.account_id)).allowed_networks)) return { refused: "Sign-in is not allowed from this network." };
  if (u.totp_enabled) {
    const given = String(code ?? "").trim();
    if (!given) return { needCode: true };
    const step = checkCode(decrypt(u.totp_secret_enc), given, Date.now(), u.totp_last_step == null ? null : Number(u.totp_last_step));
    if (step != null) await sys((q) => q.query(`UPDATE users SET totp_last_step = $2 WHERE id = $1`, [u.id, step]));
    else {
      // A recovery code works once.
      const h = recoveryHash(given);
      if (!(u.recovery_hashes ?? []).includes(h)) return { needCode: true };
      await sys((q) => q.query(`UPDATE users SET recovery_hashes = array_remove(recovery_hashes, $2) WHERE id = $1`, [u.id, h]));
    }
  }
  return { token: await startSession(u.id, u.account_id, ip), staff: toStaff(u) };
}

/** The person behind a session, or null. An idle session, a deactivated person, or a network that is not allowed ends it. */
/**
 * `background` is true for a request the desk makes by itself (the list refreshing, the "who else is looking" beat).
 * Such a request is answered while the session lives but does not count as the person using the desk: otherwise an
 * open tab would keep an absent person signed in for ever, and the idle time-out would mean nothing.
 */
export async function staffOf(token: string | undefined, ip: string | null = null, background = false): Promise<Staff | null> {
  if (!token) return null;
  const hash = tokenHash(token);
  const r = (await sys((q) => q.query(`SELECT u.id, u.account_id, u.name, u.email, u.role, u.active, a.name AS account_name, a.text_line, s.last_seen_at
    FROM sessions s JOIN users u ON u.id = s.user_id JOIN accounts a ON a.id = u.account_id WHERE s.token_hash = $1 AND s.expires_at > now()`, [hash]))).rows[0];
  if (!r) return null;
  const rules = await rulesOfAccount(r.account_id);
  const idleFor = Date.now() - new Date(r.last_seen_at).getTime();
  if (!r.active || (rules.idle_minutes && idleFor > rules.idle_minutes * 60_000) || !ipAllowed(ip, rules.allowed_networks)) {
    await sys((q) => q.query(`DELETE FROM sessions WHERE token_hash = $1`, [hash]));
    return null;
  }
  // Noting that the session was used, at most once a minute.
  if (idleFor > 60_000 && !background) await sys((q) => q.query(`UPDATE sessions SET last_seen_at = now() WHERE token_hash = $1`, [hash]));
  return toStaff(r);
}
/** Is this request one the desk made by itself, not a person's action? The desk's own script says so. */
export const isBackground = (req: Request): boolean => req.headers["x-inbox-background"] === "1";

/** How long this session has before it is ended for idleness, or null when the account sets no idle time. Never refreshes it. */
export async function sessionIdle(token: string | undefined): Promise<{ idleMinutes: number | null; endsInSeconds: number | null }> {
  if (!token) return { idleMinutes: null, endsInSeconds: null };
  const r = (await sys((q) => q.query(`SELECT s.last_seen_at, s.account_id FROM sessions s WHERE s.token_hash = $1`, [tokenHash(token)]))).rows[0];
  if (!r) return { idleMinutes: null, endsInSeconds: null };
  const minutes = (await rulesOfAccount(r.account_id)).idle_minutes ?? null;
  return { idleMinutes: minutes, endsInSeconds: minutes ? Math.max(0, Math.round((new Date(r.last_seen_at).getTime() + minutes * 60_000 - Date.now()) / 1000)) : null };
}
export async function touchSession(token: string | undefined): Promise<void> {
  if (token) await sys((q) => q.query(`UPDATE sessions SET last_seen_at = now() WHERE token_hash = $1`, [tokenHash(token)]));
}
export async function signOut(token: string | undefined): Promise<void> {
  if (token) await sys((q) => q.query(`DELETE FROM sessions WHERE token_hash = $1`, [tokenHash(token)]));
}
/** End every session of one person, on every device. */
export async function signOutEverywhere(userId: number): Promise<number> {
  return (await sys((q) => q.query(`DELETE FROM sessions WHERE user_id = $1 RETURNING token_hash`, [userId]))).rows.length;
}
export function cookieOf(req: Request): string | undefined {
  const raw = req.headers.cookie ?? "";
  for (const part of raw.split(";")) { const [k, ...v] = part.trim().split("="); if (k === COOKIE) return decodeURIComponent(v.join("=")); }
  return undefined;
}
export const ipOfRequest = (req: Request): string => plainIp(req.ip || req.socket?.remoteAddress || "");

/**
 * Staff addresses need a session; a changing request needs the app's own header (a form on another site cannot set
 * it); and the person's role must allow the address. A refusal by role is written to the audit trail.
 */
export async function needStaff(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (req.method !== "GET" && req.headers["x-inbox"] !== "1") { res.status(403).json({ error: "This request did not come from the app." }); return; }
    const staff = await staffOf(cookieOf(req), ipOfRequest(req), isBackground(req));
    if (!staff) { res.status(401).json({ error: "Please sign in." }); return; }
    const no = refusal(staff.role, req.method, req.path);
    if (no) {
      const { audit } = await import("./audit");
      await audit(staff.accountId, { kind: "person", userId: staff.userId }, "refused_by_role", null, { method: req.method, path: req.path.slice(0, 200), role: staff.role }).catch(() => undefined);
      res.status(403).json({ error: no, ok: false, why: no });
      return;
    }
    (req as Authed).staff = staff;
    next();
  } catch (e) { next(e); }
}
