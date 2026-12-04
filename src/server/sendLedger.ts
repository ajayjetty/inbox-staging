/**
 * SEND ONCE. Before a message is handed to a carrier, a claim is written to the database under a key made from the
 * account, the channel, who it is for, the words, and the customer message it answers. The key is unique, so of two
 * requests at the same moment only one gets the claim, and only the one with the claim sends.
 *
 * Carried over from the parent engine's send ledger. One change: the key also holds the customer message being
 * answered, so "Thanks!" can be said again after the customer writes again, but never twice in answer to the same one.
 */
import { createHash } from "node:crypto";
import { withAccount, type Q } from "./db";

/** "email", "text" and "web" are built in. A channel plug-in adds its own name. */
export type Channel = string;
const REFUSED = "refused";
/** A carrier refusing the same message this many times stops further tries. */
const MAX_REFUSALS = 10;
/** A claim younger than this with no outcome is treated as still going. */
const IN_FLIGHT_MS = 5 * 60_000;

export function sendKeyOf(accountId: number, channel: Channel, to: string, body: string, inReplyTo: number | null): string {
  const norm = (s: string) => (s ?? "").trim().toLowerCase().replace(/\s+/g, " ");
  return createHash("sha256").update(`${accountId}|${channel}|${norm(to)}|${norm(body)}|${inReplyTo ?? "first"}`).digest("hex");
}

function refusalsOf(providerId: string | null | undefined): number {
  const m = /^refusals:([0-9]+)$/.exec(providerId ?? "");
  return m ? Number(m[1]) : 0;
}

export type Claim =
  | { ok: true; id: number; key: string }
  | { ok: false; reason: "already-sent"; went: boolean; providerId: string | null; inFlight: boolean; refusedOut: boolean; failedBefore: boolean }
  | { ok: false; reason: "no-ledger" };

export async function claimSend(accountId: number, channel: Channel, to: string, body: string, inReplyTo: number | null, userId: number | null): Promise<Claim> {
  const key = sendKeyOf(accountId, channel, to, body, inReplyTo);
  try {
    return await withAccount(accountId, async (q) => {
      const made = await q.query<{ id: number }>(
        `INSERT INTO sent_messages (account_id, send_key, channel, recipient, status, user_id) VALUES ($1,$2,$3,$4,'claimed',$5)
         ON CONFLICT (send_key) DO NOTHING RETURNING id`, [accountId, key, channel, to.slice(0, 200), userId]);
      if (made.rows[0]) return { ok: true as const, id: made.rows[0].id, key };
      // A carrier refusal is the one outcome that proves nothing went, so the same message may be tried again.
      const again = await q.query<{ id: number }>(
        `UPDATE sent_messages SET status = 'claimed', created_at = now()
         WHERE send_key = $1 AND status = 'refused' AND coalesce(substring(provider_id from '^refusals:([0-9]+)$')::int, 0) < $2 RETURNING id`, [key, MAX_REFUSALS]);
      if (again.rows[0]) return { ok: true as const, id: again.rows[0].id, key };
      const held = (await q.query<{ status: string; created_at: Date; provider_id: string | null }>(
        `SELECT status, created_at, provider_id FROM sent_messages WHERE send_key = $1`, [key])).rows[0];
      if (!held) return { ok: false as const, reason: "no-ledger" as const };
      const age = Date.now() - new Date(held.created_at).getTime();
      return {
        ok: false as const, reason: "already-sent" as const,
        went: held.status === "sent",
        providerId: held.provider_id,
        inFlight: held.status === "claimed" && Math.abs(age) < IN_FLIGHT_MS,
        refusedOut: held.status === REFUSED,
        failedBefore: held.status === "failed",
      };
    });
  } catch (e) {
    // No ledger, no send: a message that cannot be checked is never sent "just in case".
    console.error(`[send-ledger] the claim could not be written: ${(e as Error)?.message ?? e}`);
    return { ok: false, reason: "no-ledger" };
  }
}

export async function settleSend(accountId: number, id: number, outcome: { sent: boolean; providerId?: string; countIt?: boolean }): Promise<boolean> {
  try {
    await withAccount(accountId, (q) => outcome.sent
      ? q.query(`UPDATE sent_messages SET status = 'sent', provider_id = $2 WHERE id = $1`, [id, outcome.providerId ?? null])
      : outcome.countIt === false
        ? q.query(`UPDATE sent_messages SET status = 'refused' WHERE id = $1`, [id])
        : q.query(`UPDATE sent_messages SET status = 'refused', provider_id = 'refusals:' || (coalesce(substring(provider_id from '^refusals:([0-9]+)$')::int, 0) + 1)::text WHERE id = $1`, [id]));
    return true;
  } catch (e) {
    console.error(`[send-ledger] send #${id} could not be settled: ${(e as Error)?.message ?? e}`);
    return false;
  }
}

/** Was this exact message handed to a carrier already, with any outcome but a refusal? Then it keeps its key. */
export async function triedBefore(q: Q, key: string): Promise<boolean> {
  return (await q.query(`SELECT 1 FROM sent_messages WHERE send_key = $1 AND status <> 'refused'`, [key])).rows.length > 0;
}

/** What to tell the person when a claim was not given. */
export function skippedOutcome(claim: Extract<Claim, { reason: "already-sent" }>, channel: Channel): { ok: boolean; why: string } {
  if (claim.went || claim.inFlight) return { ok: true, why: "This exact message already went, so it was not sent again." };
  const carrier = channel === "text" ? "text carrier" : "mail carrier";
  if (claim.refusedOut) return { ok: false, why: `The ${carrier} has refused this same message ${MAX_REFUSALS} times, so it was not tried again. Fix what it refuses, or change the wording.` };
  if (claim.failedBefore) return { ok: false, why: "An earlier try of this same message failed, and whether any of it went is not on record. It was not sent again; change the wording to send it afresh." };
  return { ok: false, why: `An earlier try of this same message got no answer from the ${carrier}, so it may or may not have gone. It was not sent again; change the wording to send it afresh.` };
}
