/**
 * The outside system: the shop, billing or order system a desk needs to look things up in and act on. Inbox talks
 * to it through one small interface, so any system can sit behind it. The connector that ships speaks plain JSON
 * over HTTPS to an address the account owner sets, and signs every request so the other side can check it.
 *
 * What the other side must offer (see docs/actions.md):
 *   GET  {base}/orders/{number}                      -> { number, status, total, currency, placedAt, items, email }
 *   POST {base}/refunds   { order, amount, reason, idempotencyKey } -> { id, status }
 *   POST {base}/contacts  { match: { email, phone }, set: { email, phone, address } } -> { ok }
 */
import crypto from "node:crypto";
import { readJson } from "./readJson";
import { withAccount } from "./db";
import { auditIn } from "./audit";
import { ENV } from "./env";
import { assertPublicUrl } from "./imports";
import { publicFetch } from "./publicFetch";
import { decrypt, encrypt } from "./secrets";
import type { Staff } from "./auth";

export type Order = { number: string; status: string; total?: number; currency?: string; placedAt?: string; items?: Array<{ name: string; quantity?: number }>; email?: string };
export type Connector = {
  lookupOrder(number: string): Promise<Order | null>;
  refund(r: { order: string; amount: number; reason: string; idempotencyKey: string }): Promise<{ id: string; status: string }>;
  updateContact(c: { match: { email?: string | null; phone?: string | null }; set: Record<string, string> }): Promise<void>;
};

/** An error the outside system gave on purpose (a refusal). Anything else thrown means "it did not answer". */
export class SystemRefused extends Error {}

export function signedRequest(secret: string, body: string): Record<string, string> {
  const at = String(Date.now());
  // The time is part of what is signed, so an old request cannot be replayed later.
  return { "content-type": "application/json", "x-inbox-time": at, "x-inbox-signature": crypto.createHmac("sha256", secret).update(`${at}.${body}`).digest("hex") };
}

export function httpConnector(baseUrl: string, secret: string): Connector {
  const base = baseUrl.replace(/\/+$/, "");
  const call = async (method: string, path: string, payload?: unknown): Promise<any> => {
    const body = payload === undefined ? "" : JSON.stringify(payload);
    const resp = await publicFetch(`${base}${path}`, { method, signal: AbortSignal.timeout(20_000), headers: signedRequest(secret, body), ...(payload === undefined ? {} : { body }) });
    const data = await readJson<Record<string, unknown>>(resp);
    if (resp.status === 404) return null;
    if (resp.status >= 400 && resp.status < 500) throw new SystemRefused(String((data as { message?: string }).message ?? `the system answered ${resp.status}`));
    if (!resp.ok) throw new Error(`the system answered ${resp.status}`);
    // An "OK" that cannot be read is a failure, not an empty answer.
    if (data.notJson) throw new Error(String(data.message));
    return data;
  };
  return {
    lookupOrder: async (number) => call("GET", `/orders/${encodeURIComponent(number)}`),
    refund: async (r) => { const out = await call("POST", "/refunds", r); if (!out) throw new SystemRefused("the system does not know that order"); return { id: String(out.id ?? ""), status: String(out.status ?? "done") }; },
    updateContact: async (c) => { await call("POST", "/contacts", c); },
  };
}

let forTests: Connector | null = null;
export function setConnectorForTests(c: Connector | null): void { forTests = c; }

export async function connectorFor(accountId: number): Promise<Connector | null> {
  if (forTests) return forTests;
  const row = (await withAccount(accountId, (q) => q.query<{ base_url: string; secret_enc: string }>(`SELECT base_url, secret_enc FROM connectors LIMIT 1`))).rows[0];
  return row ? httpConnector(row.base_url, decrypt(row.secret_enc)) : null;
}

export async function saveConnector(staff: Staff, baseUrl: string, secret: string): Promise<{ ok: boolean; why?: string }> {
  try { await assertPublicUrl(baseUrl, { allowPrivateForTests: ENV.allowPrivateTargetsForTests }); } catch (e) { return { ok: false, why: (e as Error).message }; }
  if (String(secret ?? "").length < 16) return { ok: false, why: "Give a shared secret of at least 16 characters. The other system uses it to check that a request is really from this desk." };
  await withAccount(staff.accountId, async (q) => {
    await q.query(`INSERT INTO connectors (account_id, base_url, secret_enc) VALUES ($1,$2,$3) ON CONFLICT (account_id) DO UPDATE SET base_url = excluded.base_url, secret_enc = excluded.secret_enc`, [staff.accountId, baseUrl.trim(), encrypt(secret)]);
    await auditIn(q, staff.accountId, { kind: "person", userId: staff.userId }, "connector_saved", null, {});
  });
  return { ok: true };
}
