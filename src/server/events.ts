/**
 * Outgoing webhooks: an account can ask to be told, at an address of its own, when things happen on the desk.
 * Each call is signed with that webhook's secret and written to a log. A webhook is told about things; it cannot
 * make the desk do anything.
 */
import { withAccount } from "./db";
import { auditIn } from "./audit";
import { signedRequest } from "./connector";
import { ENV } from "./env";
import { assertPublicUrl } from "./imports";
import { publicFetch } from "./publicFetch";
import { redact } from "./privacy";
import { decrypt, encrypt } from "./secrets";
import type { Staff } from "./auth";

export const EVENTS = ["ticket.created", "message.received", "reply.sent", "action.done"] as const;
export type EventName = (typeof EVENTS)[number];

export async function emit(accountId: number, event: EventName, data: Record<string, unknown>): Promise<number> {
  const hooks = (await withAccount(accountId, (q) => q.query<{ id: number; url: string; secret_enc: string }>(`SELECT id, url, secret_enc FROM webhooks WHERE active AND $1 = ANY(events)`, [event]))).rows;
  let ok = 0;
  for (const h of hooks) {
    // Card and ID numbers never leave by a webhook, wherever in the data they are.
    const body = JSON.stringify({ event, at: new Date().toISOString(), data }, (_k, v) => (typeof v === "string" ? redact(v).text : v));
    let status: number | null = null, error: string | null = null;
    try {
      const url = await assertPublicUrl(h.url, { allowPrivateForTests: ENV.allowPrivateTargetsForTests });
      const resp = await publicFetch(url, { method: "POST", signal: AbortSignal.timeout(5_000), headers: signedRequest(decrypt(h.secret_enc), body), body });
      status = resp.status;
      if (resp.ok) ok++; else error = `it answered ${resp.status}`;
    } catch (e) { error = String((e as Error)?.message ?? e).slice(0, 200); }
    await withAccount(accountId, (q) => q.query(`INSERT INTO webhook_log (account_id, webhook_id, event, status, ok, error) VALUES ($1,$2,$3,$4,$5,$6)`, [accountId, h.id, event, status, error == null, error])).catch((e) => console.error(`[webhook] the result of a call could not be recorded: ${(e as Error)?.message}`));
  }
  return ok;
}
/** Tell webhooks without making the caller wait or fail. */
export function emitLater(accountId: number, event: EventName, data: Record<string, unknown>): void {
  void emit(accountId, event, data).catch((e) => console.error(`[webhook] ${event}: ${(e as Error)?.message}`));
}

export async function saveWebhook(staff: Staff, input: Record<string, unknown>): Promise<{ ok: boolean; why?: string; id?: number }> {
  // With an id, an existing webhook is switched on or off. Its address and secret stay as they were.
  if (input.id != null) return withAccount(staff.accountId, async (q) => {
    const id = Number(input.id), active = input.active !== false;
    if (!(await q.query(`UPDATE webhooks SET active = $2 WHERE id = $1 RETURNING id`, [id, active])).rows.length) return { ok: false, why: "There is no such webhook." };
    await auditIn(q, staff.accountId, { kind: "person", userId: staff.userId }, "webhook_saved", null, { webhookId: id, active });
    return { ok: true, id };
  });
  try { await assertPublicUrl(String(input.url ?? ""), { allowPrivateForTests: ENV.allowPrivateTargetsForTests }); } catch (e) { return { ok: false, why: (e as Error).message }; }
  const events = (Array.isArray(input.events) ? input.events : []).map(String).filter((e) => (EVENTS as readonly string[]).includes(e));
  if (!events.length) return { ok: false, why: `Pick at least one of: ${EVENTS.join(", ")}.` };
  const secret = String(input.secret ?? "");
  if (secret.length < 16) return { ok: false, why: "Give a secret of at least 16 characters. Your side uses it to check the call is from this desk." };
  return withAccount(staff.accountId, async (q) => {
    const id = (await q.query<{ id: number }>(`INSERT INTO webhooks (account_id, url, secret_enc, events, active) VALUES ($1,$2,$3,$4,$5) RETURNING id`, [staff.accountId, String(input.url).trim(), encrypt(secret), events, input.active !== false])).rows[0].id;
    await auditIn(q, staff.accountId, { kind: "person", userId: staff.userId }, "webhook_saved", null, { webhookId: id, events });
    return { ok: true, id };
  });
}
export async function listWebhooks(staff: Staff) {
  return (await withAccount(staff.accountId, (q) => q.query(`SELECT w.id, w.url, w.events, w.active, (SELECT json_agg(l ORDER BY l.id DESC) FROM (SELECT event, status, ok, error, at, id FROM webhook_log x WHERE x.webhook_id = w.id ORDER BY id DESC LIMIT 5) l) AS recent FROM webhooks w ORDER BY w.id`))).rows;
}
