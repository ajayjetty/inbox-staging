/**
 * The people on an account: adding them, their roles, switching them off, their two-step sign-in, and the account's
 * sign-in rules. The sign-in tables sit outside the account wall (they are read before an account is known), so
 * every function here names the account in its query, and the tests check one account cannot reach another's people.
 */
import crypto from "node:crypto";
import { sys, withAccount } from "./db";
import { audit } from "./audit";
import { cleanNetworks, hashPassword, passwordOk, signOutEverywhere, type Staff } from "./auth";
import { ROLES, type Role } from "./roles";
import { decrypt, encrypt } from "./secrets";
import { checkCode, newRecoveryCodes, newSecret, otpauthUrl, recoveryHash } from "./totp";

const person = (s: Staff) => ({ kind: "person" as const, userId: s.userId });
const isRole = (r: unknown): r is Role => (ROLES as readonly string[]).includes(String(r));
const MIN_PASSWORD = 10;

export async function listPeople(staff: Staff) {
  return (await sys((q) => q.query(`SELECT id, name, email, role, active, totp_enabled AS two_step, (SELECT max(last_seen_at) FROM sessions s WHERE s.user_id = u.id) AS last_seen FROM users u WHERE account_id = $1 ORDER BY id`, [staff.accountId]))).rows;
}

async function owners(accountId: number): Promise<number[]> {
  return (await sys((q) => q.query<{ id: number }>(`SELECT id FROM users WHERE account_id = $1 AND role = 'owner' AND active`, [accountId]))).rows.map((r) => r.id);
}

export async function addPerson(staff: Staff, input: Record<string, unknown>): Promise<{ ok: boolean; why?: string; id?: number }> {
  const email = String(input.email ?? "").trim().toLowerCase(), name = String(input.name ?? "").trim().slice(0, 120), password = String(input.password ?? "");
  if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(email)) return { ok: false, why: "Give the person's email address." };
  if (!name) return { ok: false, why: "Give the person's name." };
  if (!isRole(input.role)) return { ok: false, why: `Pick a role: ${ROLES.join(", ")}.` };
  if (password.length < MIN_PASSWORD) return { ok: false, why: `A password needs at least ${MIN_PASSWORD} characters.` };
  try {
    const id = (await sys((q) => q.query<{ id: number }>(`INSERT INTO users (account_id, email, name, password_hash, role) VALUES ($1,$2,$3,$4,$5) RETURNING id`, [staff.accountId, email, name, hashPassword(password), input.role]))).rows[0].id;
    await audit(staff.accountId, person(staff), "person_added", null, { userId: id, role: input.role });
    return { ok: true, id };
  } catch (e) { if (/unique/i.test((e as Error).message)) return { ok: false, why: "Someone already signs in with that email." }; throw e; }
}

/** Change a role or switch a person off. The last active owner cannot be demoted or switched off. */
export async function changePerson(staff: Staff, userId: number, change: { role?: unknown; active?: unknown }): Promise<{ ok: boolean; why?: string }> {
  const u = (await sys((q) => q.query(`SELECT id, role, active FROM users WHERE id = $1 AND account_id = $2`, [userId, staff.accountId]))).rows[0];
  if (!u) return { ok: false, why: "There is no such person on this account." };
  const role = change.role === undefined ? u.role : change.role, active = change.active === undefined ? u.active : change.active === true;
  if (!isRole(role)) return { ok: false, why: `Pick a role: ${ROLES.join(", ")}.` };
  const left = (await owners(staff.accountId)).filter((id) => id !== userId);
  if (u.role === "owner" && u.active && (role !== "owner" || !active) && !left.length) return { ok: false, why: "An account needs at least one owner. Make someone else an owner first." };
  await sys((q) => q.query(`UPDATE users SET role = $3, active = $4 WHERE id = $1 AND account_id = $2`, [userId, staff.accountId, role, active]));
  if (role !== u.role) await audit(staff.accountId, person(staff), "role_changed", null, { userId, from: u.role, to: role });
  if (!active && u.active) { await signOutEverywhere(userId); await audit(staff.accountId, person(staff), "person_deactivated", null, { userId }); }
  // A changed role takes effect at once: the role is read from the person on every request, not kept in the session.
  return { ok: true };
}

export async function signOutPerson(staff: Staff, userId: number): Promise<{ ok: boolean; ended?: number }> {
  if (userId !== staff.userId && !(await sys((q) => q.query(`SELECT 1 FROM users WHERE id = $1 AND account_id = $2`, [userId, staff.accountId]))).rows.length) return { ok: false };
  const ended = await signOutEverywhere(userId);
  await audit(staff.accountId, person(staff), "signed_out_everywhere", null, { userId, ended });
  return { ok: true, ended };
}

/** Two-step sign-in, step one: make a secret for the person's authenticator app. Nothing is switched on yet. */
export async function twoStepStart(staff: Staff): Promise<{ ok: boolean; why?: string; secret?: string; url?: string }> {
  const secret = newSecret();
  // While it is on, starting again would switch it off with no code. Switching it off asks for one.
  const set = await sys((q) => q.query(`UPDATE users SET totp_secret_enc = $2 WHERE id = $1 AND NOT totp_enabled RETURNING id`, [staff.userId, encrypt(secret)]));
  if (!set.rows.length) return { ok: false, why: "Two-step sign-in is already on. Turn it off first, with a code from your app." };
  return { ok: true, secret, url: otpauthUrl(secret, staff.email) };
}
/** Step two: the person proves the app works by typing a code. Recovery codes are shown once, here, and stored only as hashes. */
export async function twoStepConfirm(staff: Staff, code: string): Promise<{ ok: boolean; why?: string; recoveryCodes?: string[] }> {
  const u = (await sys((q) => q.query(`SELECT totp_secret_enc FROM users WHERE id = $1`, [staff.userId]))).rows[0];
  if (!u?.totp_secret_enc) return { ok: false, why: "Start setting it up first." };
  const step = checkCode(decrypt(u.totp_secret_enc), code);
  if (step == null) return { ok: false, why: "That code is not right. Check the time on your phone and try the next code." };
  const codes = newRecoveryCodes();
  await sys((q) => q.query(`UPDATE users SET totp_enabled = true, totp_last_step = $2, recovery_hashes = $3 WHERE id = $1`, [staff.userId, step, codes.map(recoveryHash)]));
  await audit(staff.accountId, person(staff), "two_step_on", null, {});
  return { ok: true, recoveryCodes: codes };
}
export async function twoStepDisable(staff: Staff, code: string): Promise<{ ok: boolean; why?: string }> {
  const u = (await sys((q) => q.query(`SELECT totp_secret_enc, totp_enabled, totp_last_step FROM users WHERE id = $1`, [staff.userId]))).rows[0];
  if (!u?.totp_enabled) return { ok: false, why: "Two-step sign-in is not on." };
  if (checkCode(decrypt(u.totp_secret_enc), code, Date.now(), u.totp_last_step == null ? null : Number(u.totp_last_step)) == null) return { ok: false, why: "That code is not right." };
  await sys((q) => q.query(`UPDATE users SET totp_enabled = false, totp_secret_enc = NULL, recovery_hashes = '{}' WHERE id = $1`, [staff.userId]));
  await audit(staff.accountId, person(staff), "two_step_off", null, {});
  return { ok: true };
}

export async function sessionRules(staff: Staff) {
  const r = (await withAccount(staff.accountId, (q) => q.query(`SELECT idle_minutes, allowed_networks FROM account_settings LIMIT 1`))).rows[0];
  return { idleMinutes: r?.idle_minutes ?? null, allowedNetworks: r?.allowed_networks ?? [] };
}
/**
 * Set how long an idle session lasts and which networks may sign in. A network list that would shut out the person
 * setting it is refused, so nobody locks themselves out by a typing slip.
 */
export async function saveSessionRules(staff: Staff, input: Record<string, unknown>, fromIp: string): Promise<{ ok: boolean; why?: string; idleMinutes?: number | null; allowedNetworks?: string[] }> {
  const idle = input.idleMinutes == null || input.idleMinutes === "" ? null : Math.round(Number(input.idleMinutes));
  if (idle != null && !(idle >= 5 && idle <= 60 * 24 * 14)) return { ok: false, why: "An idle time is between 5 minutes and 14 days." };
  const given = Array.isArray(input.allowedNetworks) ? input.allowedNetworks : [], networks = cleanNetworks(given);
  if (networks.length !== given.filter((x) => String(x).trim()).length) return { ok: false, why: "A network is an address like 203.0.113.7, or a range like 203.0.113.0/24." };
  const { ipAllowed } = await import("./auth");
  if (networks.length && !ipAllowed(fromIp, networks)) return { ok: false, why: `Those networks do not include the one you are on now (${fromIp}), so you would be signed out. Add it first.` };
  await withAccount(staff.accountId, (q) => q.query(`INSERT INTO account_settings (account_id, idle_minutes, allowed_networks) VALUES ($1,$2,$3) ON CONFLICT (account_id) DO UPDATE SET idle_minutes = excluded.idle_minutes, allowed_networks = excluded.allowed_networks`, [staff.accountId, idle, networks]));
  await audit(staff.accountId, person(staff), "session_rules_saved", null, { idleMinutes: idle, networks: networks.length });
  return { ok: true, idleMinutes: idle, allowedNetworks: networks };
}

/** Change your own password. The old one is asked for again, and every session of yours ends, this one included. */
export async function changeMyPassword(staff: Staff, current: string, next: string): Promise<{ ok: boolean; why?: string }> {
  const u = (await sys((q) => q.query<{ password_hash: string }>(`SELECT password_hash FROM users WHERE id = $1`, [staff.userId]))).rows[0];
  if (!u || !passwordOk(current, u.password_hash)) return { ok: false, why: "That is not your current password." };
  if (next.length < MIN_PASSWORD) return { ok: false, why: `A password needs at least ${MIN_PASSWORD} characters.` };
  if (next === current) return { ok: false, why: "The new password is the same as the old one." };
  await sys((q) => q.query(`UPDATE users SET password_hash = $2 WHERE id = $1`, [staff.userId, hashPassword(next)]));
  const ended = await signOutEverywhere(staff.userId);
  await audit(staff.accountId, person(staff), "password_changed", null, { ended });
  return { ok: true };
}

/**
 * Make a new, empty account with one owner. This is how a business, or one client of an agency, gets its own desk on
 * an install. It is not on any web address: whoever runs the server does it with `scripts/new-account.mts`.
 */
export async function createAccount(input: { name: string; ownerEmail: string; ownerName: string; password: string }): Promise<{ ok: boolean; why?: string; accountId?: number; chatKey?: string }> {
  const name = String(input.name ?? "").trim().slice(0, 120), email = String(input.ownerEmail ?? "").trim().toLowerCase(), ownerName = String(input.ownerName ?? "").trim().slice(0, 120);
  if (!name) return { ok: false, why: "Give the account a name." };
  if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(email)) return { ok: false, why: "Give the owner's email address." };
  if (!ownerName) return { ok: false, why: "Give the owner's name." };
  if (String(input.password ?? "").length < MIN_PASSWORD) return { ok: false, why: `A password needs at least ${MIN_PASSWORD} characters.` };
  if ((await sys((q) => q.query(`SELECT 1 FROM users WHERE lower(email) = $1`, [email]))).rows.length) return { ok: false, why: "Someone already signs in with that email. One email belongs to one account." };
  // The chat key is public (it sits in the website's page), so it only needs to be unguessable enough not to collide.
  const chatKey = `${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 30) || "desk"}-${crypto.randomBytes(5).toString("hex")}`;
  const accountId = await sys(async (q) => {
    const id = (await q.query<{ id: number }>(`INSERT INTO accounts (name, chat_key) VALUES ($1,$2) RETURNING id`, [name, chatKey])).rows[0].id;
    await q.query(`INSERT INTO users (account_id, email, name, password_hash, role) VALUES ($1,$2,$3,$4,'owner')`, [id, email, ownerName, hashPassword(input.password)]);
    return id;
  });
  await audit(accountId, { kind: "system" }, "account_created", null, {});
  return { ok: true, accountId, chatKey };
}
