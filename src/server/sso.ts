/**
 * Single sign-on with OpenID Connect: the account's own sign-in system vouches for a person, and Inbox starts a
 * session for the matching person on that account. The standard code flow with PKCE is used. The identity token's
 * signature is checked against the provider's published keys, along with who issued it, who it is for, when it
 * runs out, and the one-time value this sign-in started with.
 *
 * A person must already exist on the account with that email, and be active. Signing in this way never creates one.
 */
import crypto from "node:crypto";
import { sys } from "./db";
import { audit } from "./audit";
import { startSession, type Staff } from "./auth";
import { ENV } from "./env";
import { assertPublicUrl } from "./imports";
import { decrypt, encrypt } from "./secrets";

const b64url = (b: Buffer): string => b.toString("base64url");
const sha256 = (s: string): Buffer => crypto.createHash("sha256").update(s).digest();
const callbackUrl = (): string => `${ENV.publicUrl.replace(/\/$/, "")}/api/sso/callback`;

type Discovery = { issuer: string; authorization_endpoint: string; token_endpoint: string; jwks_uri: string };
async function discover(issuer: string): Promise<Discovery> {
  const base = (await assertPublicUrl(issuer, { allowPrivateForTests: ENV.allowPrivateTargetsForTests })).toString().replace(/\/+$/, "");
  const resp = await fetch(`${base}/.well-known/openid-configuration`, { redirect: "manual", signal: AbortSignal.timeout(10_000) });
  if (!resp.ok) throw new Error(`the sign-in system answered ${resp.status} when asked how it works`);
  const d = (await resp.json()) as Discovery;
  // The document must speak for the issuer it was fetched from, and every address in it is checked before use.
  if (String(d.issuer).replace(/\/+$/, "") !== base) throw new Error("the sign-in system's description names a different issuer");
  for (const u of [d.authorization_endpoint, d.token_endpoint, d.jwks_uri]) await assertPublicUrl(String(u), { allowPrivateForTests: ENV.allowPrivateTargetsForTests });
  return d;
}

export async function saveSso(staff: Staff, input: Record<string, unknown>): Promise<{ ok: boolean; why?: string }> {
  const issuer = String(input.issuer ?? "").trim().replace(/\/+$/, ""), clientId = String(input.clientId ?? "").trim(), secret = String(input.clientSecret ?? "");
  if (!clientId) return { ok: false, why: "Give the client id your sign-in system gave you." };
  try { await discover(issuer); } catch (e) { return { ok: false, why: `That sign-in system could not be read: ${(e as Error).message}.` }; }
  const had = (await sys((q) => q.query(`SELECT client_secret_enc FROM sso_configs WHERE account_id = $1`, [staff.accountId]))).rows[0];
  if (!secret && !had) return { ok: false, why: "Give the client secret." };
  await sys((q) => q.query(`INSERT INTO sso_configs (account_id, issuer, client_id, client_secret_enc, required) VALUES ($1,$2,$3,$4,$5)
    ON CONFLICT (account_id) DO UPDATE SET issuer = excluded.issuer, client_id = excluded.client_id, client_secret_enc = excluded.client_secret_enc, required = excluded.required`,
    [staff.accountId, issuer, clientId, secret ? encrypt(secret) : had.client_secret_enc, input.required === true]));
  await audit(staff.accountId, { kind: "person", userId: staff.userId }, "sso_saved", null, { issuer, required: input.required === true });
  return { ok: true };
}
export async function ssoOf(staff: Staff) {
  const c = (await sys((q) => q.query(`SELECT issuer, client_id, required FROM sso_configs WHERE account_id = $1`, [staff.accountId]))).rows[0];
  return c ? { issuer: c.issuer, clientId: c.client_id, required: c.required, callback: callbackUrl() } : { issuer: null, clientId: null, required: false, callback: callbackUrl() };
}

/** Begin: find the account by the person's email and hand back the address to send their browser to. */
export async function ssoStart(email: string): Promise<{ url: string } | { why: string }> {
  const c = (await sys((q) => q.query(`SELECT s.* FROM users u JOIN sso_configs s ON s.account_id = u.account_id WHERE lower(u.email) = lower($1) AND u.active`, [String(email).trim()]))).rows[0];
  // The same answer whether or not the email is known, so this address cannot be used to find out who has an account.
  if (!c) return { why: "Single sign-on is not set up for that email." };
  let d: Discovery;
  try { d = await discover(c.issuer); } catch { return { why: "The sign-in system could not be reached. Try again in a moment." }; }
  const state = b64url(crypto.randomBytes(24)), nonce = b64url(crypto.randomBytes(24)), verifier = b64url(crypto.randomBytes(32));
  await sys(async (q) => { await q.query(`DELETE FROM sso_states WHERE expires_at < now()`); await q.query(`INSERT INTO sso_states (state_hash, account_id, nonce, verifier, expires_at) VALUES ($1,$2,$3,$4, now() + interval '10 minutes')`, [sha256(state).toString("hex"), c.account_id, nonce, verifier]); });
  const u = new URL(d.authorization_endpoint);
  for (const [k, v] of Object.entries({ response_type: "code", client_id: c.client_id, redirect_uri: callbackUrl(), scope: "openid email", state, nonce, code_challenge: b64url(sha256(verifier)), code_challenge_method: "S256", login_hint: String(email).trim() })) u.searchParams.set(k, v);
  return { url: u.toString() };
}

type Jwk = { kty: string; kid?: string; n?: string; e?: string; alg?: string; use?: string };
/** Check an identity token: its signature (RS256) against the provider's keys, then what it claims. Returns the claims. */
export async function verifyIdToken(token: string, d: Discovery, clientId: string, nonce: string, now = Date.now()): Promise<Record<string, any>> {
  const [h, p, sig] = String(token).split(".");
  if (!h || !p || !sig) throw new Error("the identity token is not in three parts");
  const header = JSON.parse(Buffer.from(h, "base64url").toString("utf8")), claims = JSON.parse(Buffer.from(p, "base64url").toString("utf8"));
  // Only RS256. In particular "none" and the shared-secret kinds are refused, whatever the token says about itself.
  if (header.alg !== "RS256") throw new Error(`the identity token is signed in a way that is not accepted (${String(header.alg)})`);
  const resp = await fetch(d.jwks_uri, { redirect: "manual", signal: AbortSignal.timeout(10_000) });
  if (!resp.ok) throw new Error("the sign-in system's keys could not be fetched");
  const keys = ((await resp.json()) as { keys?: Jwk[] }).keys ?? [];
  const jwk = keys.find((k) => k.kty === "RSA" && (!header.kid || k.kid === header.kid));
  if (!jwk) throw new Error("the sign-in system has no key that matches this token");
  const ok = crypto.verify("RSA-SHA256", Buffer.from(`${h}.${p}`), crypto.createPublicKey({ key: jwk as crypto.JsonWebKey, format: "jwk" }), Buffer.from(sig, "base64url"));
  if (!ok) throw new Error("the identity token's signature is not right");
  if (String(claims.iss).replace(/\/+$/, "") !== String(d.issuer).replace(/\/+$/, "")) throw new Error("the identity token came from a different issuer");
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!aud.includes(clientId)) throw new Error("the identity token was made for a different application");
  if (!(Number(claims.exp) * 1000 > now)) throw new Error("the identity token has run out");
  if (claims.nonce !== nonce) throw new Error("the identity token does not belong to this sign-in");
  return claims;
}

/** Finish: swap the code for an identity token, check it, and start a session for the matching person. */
export async function ssoFinish(code: string, state: string, ip: string | null): Promise<{ token: string; accountId: number; userId: number } | { why: string }> {
  // The state is used once: it is deleted as it is read.
  const st = (await sys((q) => q.query(`DELETE FROM sso_states WHERE state_hash = $1 AND expires_at > now() RETURNING account_id, nonce, verifier`, [sha256(String(state)).toString("hex")]))).rows[0];
  if (!st) return { why: "That sign-in has run out or was already used. Start again." };
  const c = (await sys((q) => q.query(`SELECT * FROM sso_configs WHERE account_id = $1`, [st.account_id]))).rows[0];
  if (!c) return { why: "Single sign-on is no longer set up for this account." };
  try {
    const d = await discover(c.issuer);
    const resp = await fetch(d.token_endpoint, { method: "POST", redirect: "manual", signal: AbortSignal.timeout(10_000), headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "authorization_code", code: String(code), redirect_uri: callbackUrl(), client_id: c.client_id, client_secret: decrypt(c.client_secret_enc), code_verifier: st.verifier }).toString() });
    if (!resp.ok) return { why: "The sign-in system did not accept the sign-in." };
    const claims = await verifyIdToken(String(((await resp.json()) as { id_token?: string }).id_token ?? ""), d, c.client_id, st.nonce);
    const email = String(claims.email ?? "").trim().toLowerCase();
    if (!email || claims.email_verified === false) return { why: "The sign-in system did not give a checked email address." };
    // The person must already be on THIS account. An email that belongs to another account's person does not get in.
    const u = (await sys((q) => q.query(`SELECT id FROM users WHERE lower(email) = $1 AND account_id = $2 AND active`, [email, st.account_id]))).rows[0];
    if (!u) return { why: "There is nobody with that email on this account. Ask an owner to add you." };
    await audit(st.account_id, { kind: "person", userId: u.id }, "signed_in", null, { by: "single sign-on" });
    return { token: await startSession(u.id, st.account_id, ip), accountId: st.account_id, userId: u.id };
  } catch (e) {
    console.error(`[sso] ${(e as Error)?.message}`);
    return { why: "The sign-in could not be checked, so nobody was signed in." };
  }
}
