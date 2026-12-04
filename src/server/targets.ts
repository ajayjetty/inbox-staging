/**
 * Reply-time and resolve-time targets, the warning before a miss, and escalation of a ticket nobody has answered.
 * All of it counts business time (hours.ts) and takes the clock as an argument. `runTimers` is called once a minute
 * by the server and directly by tests with a fake clock. It raises alerts for staff; it never sends anything to a customer.
 */
import { sys, withAccount, type Q } from "./db";
import { auditIn } from "./audit";
import { addBusinessMs, businessMsBetween } from "./hours";
import { settingsIn, type DeskSettings } from "./settings";
import { PRIORITIES } from "./tickets";

export type TargetState = "met" | "ok" | "warning" | "missed";
export type Target = { dueAt: string | null; state: TargetState };
export type Facts = { createdAt: Date; firstReplyAt: Date | null; solvedAt: Date | null };

function one(s: DeskSettings, start: Date, minutes: number | null, doneAt: Date | null, now: Date): Target | null {
  if (!minutes) return null;
  const due = addBusinessMs(s, start, minutes * 60_000);
  if (!due) return { dueAt: null, state: "ok" };
  if (doneAt) return { dueAt: due.toISOString(), state: doneAt.getTime() <= due.getTime() ? "met" : "missed" };
  if (now.getTime() > due.getTime()) return { dueAt: due.toISOString(), state: "missed" };
  const used = businessMsBetween(s, start, now);
  return { dueAt: due.toISOString(), state: used >= s.warnFraction * minutes * 60_000 ? "warning" : "ok" };
}

/** Where a ticket stands against the account's targets at `now`. Null for a target the account has not set. */
export function targetsOf(s: DeskSettings, f: Facts, now: Date): { firstReply: Target | null; resolve: Target | null } {
  return { firstReply: one(s, f.createdAt, s.firstReplyMinutes, f.firstReplyAt, now), resolve: one(s, f.createdAt, s.resolveMinutes, f.solvedAt, now) };
}

const FACTS_SQL = `
  SELECT c.id, c.status, c.priority, c.created_at, c.solved_at, c.warned_for, c.missed_for, c.warned_resolve, c.missed_resolve, c.escalated_for, c.visitor_name, c.visitor_email, c.visitor_phone,
    (SELECT min(m.created_at) FROM messages m WHERE m.conversation_id = c.id AND m.sender = 'customer') AS first_in,
    (SELECT min(m.created_at) FROM messages m WHERE m.conversation_id = c.id AND m.sender = 'person') AS first_reply,
    (SELECT max(m.id) FROM messages m WHERE m.conversation_id = c.id AND m.sender = 'customer') AS last_in_id,
    (SELECT max(m.created_at) FROM messages m WHERE m.conversation_id = c.id AND m.sender = 'customer') AS last_in_at,
    (SELECT max(m.id) FROM messages m WHERE m.conversation_id = c.id AND m.sender = 'person') AS last_reply_id
  FROM conversations c`;
export const factsOf = (r: Record<string, any>): Facts => ({ createdAt: new Date(r.first_in ?? r.created_at), firstReplyAt: r.first_reply ? new Date(r.first_reply) : null, solvedAt: r.solved_at ? new Date(r.solved_at) : null });

export async function targetsForTicket(q: Q, conversationId: number, now: Date) {
  const r = (await q.query(`${FACTS_SQL} WHERE c.id = $1`, [conversationId])).rows[0];
  return r ? targetsOf(await settingsIn(q), factsOf(r), now) : null;
}

/** Targets for many tickets at once, for the list. */
export async function targetsForMany(accountId: number, ids: number[], now: Date): Promise<Map<number, ReturnType<typeof targetsOf>>> {
  const out = new Map<number, ReturnType<typeof targetsOf>>();
  if (!ids.length) return out;
  await withAccount(accountId, async (q) => {
    const s = await settingsIn(q);
    if (!s.firstReplyMinutes && !s.resolveMinutes) return;
    for (const r of (await q.query(`${FACTS_SQL} WHERE c.id = ANY($1::int[])`, [ids])).rows) out.set(r.id, targetsOf(s, factsOf(r), now));
  });
  return out;
}

export type TimerResult = { warned: number[]; missed: number[]; escalated: number[] };

/** One pass over an account's active tickets. Each target warns once and is missed once per ticket; an escalation happens once per customer message. */
export async function runTimers(accountId: number, now: Date): Promise<TimerResult> {
  const result: TimerResult = { warned: [], missed: [], escalated: [] };
  await withAccount(accountId, async (q) => {
    const s = await settingsIn(q);
    if (!s.firstReplyMinutes && !s.resolveMinutes && !s.escalateAfterMinutes) return;
    const rows = (await q.query(`${FACTS_SQL} WHERE c.status NOT IN ('solved','closed') AND NOT c.junk AND c.merged_into IS NULL AND (c.snoozed_until IS NULL OR c.snoozed_until <= $1)`, [now])).rows;
    for (const r of rows) {
      const who = r.visitor_name || r.visitor_email || r.visitor_phone || "a visitor";
      const t = targetsOf(s, factsOf(r), now);
      // Each target is told about on its own: a late first reply says nothing about a ticket that is also late to be solved.
      for (const [name, state, warned, missed, sets] of [
        ["first reply", t.firstReply?.state, r.warned_for != null, r.missed_for != null, ["warned_for = id", "missed_for = id"]],
        ["resolve", t.resolve?.state, r.warned_resolve, r.missed_resolve, ["warned_resolve = true", "missed_resolve = true"]],
      ] as Array<[string, TargetState | undefined, boolean, boolean, [string, string]]>) {
        if (state === "missed" && !missed) {
          await q.query(`UPDATE conversations SET ${sets.join(", ")} WHERE id = $1`, [r.id]);
          await q.query(`INSERT INTO alerts (account_id, kind, body, conversation_id) VALUES ($1,'target_missed',$2,$3)`, [accountId, `The ${name} target was missed for ${who}.`, r.id]);
          await auditIn(q, accountId, { kind: "system" }, "target_missed", r.id, { target: name });
          result.missed.push(r.id);
        } else if (state === "warning" && !warned) {
          await q.query(`UPDATE conversations SET ${sets[0]} WHERE id = $1`, [r.id]);
          await q.query(`INSERT INTO alerts (account_id, kind, body, conversation_id) VALUES ($1,'target_warning',$2,$3)`, [accountId, `The ${name} target for ${who} is close.`, r.id]);
          await auditIn(q, accountId, { kind: "system" }, "target_warning", r.id, { target: name });
          result.warned.push(r.id);
        }
      }
      // Escalation: the customer's last message has had no reply from a person for too long.
      const unanswered = r.last_in_id != null && (r.last_reply_id == null || r.last_reply_id < r.last_in_id);
      if (s.escalateAfterMinutes && unanswered && r.escalated_for !== r.last_in_id && businessMsBetween(s, new Date(r.last_in_at), now) >= s.escalateAfterMinutes * 60_000) {
        const up = PRIORITIES[Math.min(PRIORITIES.length - 1, PRIORITIES.indexOf(r.priority) + 1)];
        await q.query(`UPDATE conversations SET priority = $2, escalated_for = $3, needs_person = true WHERE id = $1`, [r.id, up, r.last_in_id]);
        await q.query(`INSERT INTO alerts (account_id, kind, body, conversation_id) VALUES ($1,'escalated',$2,$3)`, [accountId, `${who} has waited ${s.escalateAfterMinutes} business minutes with no reply. Priority is now ${up}.`, r.id]);
        await auditIn(q, accountId, { kind: "system" }, "escalated", r.id, { from: r.priority, to: up, afterMinutes: s.escalateAfterMinutes });
        result.escalated.push(r.id);
      }
    }
  });
  return result;
}

/** Every account, for the once-a-minute pass. A failure in one account never stops the others. */
export async function runAllTimers(now = new Date()): Promise<void> {
  const ids = (await sys((q) => q.query<{ id: number }>(`SELECT id FROM accounts ORDER BY id`))).rows.map((r) => r.id);
  for (const id of ids) await runTimers(id, now).catch((e) => console.error(`[timers] account ${id}: ${(e as Error)?.message}`));
}
