/** Sign-in for staff. Passwords are hashed with scrypt; a session is a random token whose hash is stored. */
import crypto from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { sys } from "./db";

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
const SESSION_DAYS = 14;

export async function signIn(email: string, password: string): Promise<{ token: string; staff: Staff } | null> {
  const u = (await sys((q) => q.query(`SELECT u.*, a.name AS account_name, a.text_line FROM users u JOIN accounts a ON a.id = u.account_id WHERE lower(u.email) = lower($1)`, [email.trim()]))).rows[0];
  if (!u || !passwordOk(password, u.password_hash)) return null;
  const token = crypto.randomBytes(32).toString("base64url");
  await sys((q) => q.query(`INSERT INTO sessions (token_hash, user_id, account_id, expires_at) VALUES ($1,$2,$3, now() + ($4 || ' days')::interval)`, [tokenHash(token), u.id, u.account_id, String(SESSION_DAYS)]));
  return { token, staff: { userId: u.id, accountId: u.account_id, name: u.name, email: u.email, role: u.role, accountName: u.account_name, textLine: u.text_line } };
}
export async function staffOf(token: string | undefined): Promise<Staff | null> {
  if (!token) return null;
  const r = (await sys((q) => q.query(`SELECT u.id, u.account_id, u.name, u.email, u.role, a.name AS account_name, a.text_line
    FROM sessions s JOIN users u ON u.id = s.user_id JOIN accounts a ON a.id = u.account_id WHERE s.token_hash = $1 AND s.expires_at > now()`, [tokenHash(token)]))).rows[0];
  return r ? { userId: r.id, accountId: r.account_id, name: r.name, email: r.email, role: r.role, accountName: r.account_name, textLine: r.text_line } : null;
}
export async function signOut(token: string | undefined): Promise<void> {
  if (token) await sys((q) => q.query(`DELETE FROM sessions WHERE token_hash = $1`, [tokenHash(token)]));
}
export function cookieOf(req: Request): string | undefined {
  const raw = req.headers.cookie ?? "";
  for (const part of raw.split(";")) { const [k, ...v] = part.trim().split("="); if (k === COOKIE) return decodeURIComponent(v.join("=")); }
  return undefined;
}
/** Staff addresses need a session, and a changing request needs the app's own header (a form on another site cannot set it). */
export async function needStaff(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (req.method !== "GET" && req.headers["x-inbox"] !== "1") { res.status(403).json({ error: "This request did not come from the app." }); return; }
    const staff = await staffOf(cookieOf(req));
    if (!staff) { res.status(401).json({ error: "Please sign in." }); return; }
    (req as Authed).staff = staff;
    next();
  } catch (e) { next(e); }
}
