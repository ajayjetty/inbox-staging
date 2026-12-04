/**
 * Work the server does in the background, kept as rows in the database so that more than one server process can
 * share it and none of it is lost when a process stops.
 *
 * A job is claimed by one worker at a time. The claim has an end time: if the worker dies, the claim runs out and
 * another worker takes the job. So a job can run more than once, and every job is written so that running it again
 * is safe. For sends that safety is not in this file: it is the send ledger (sendLedger.ts), which never hands the
 * same message to a carrier twice. A send interrupted half way is not sent again; a person is told it may or may
 * not have gone.
 *
 * This table holds no customer text once a job is done (the payload is emptied), and the app role cannot read it.
 */
import crypto from "node:crypto";
import { sys } from "./db";
import { scrub } from "./log";

export type Job = { id: number; account_id: number | null; kind: string; payload: any; attempts: number; max_attempts: number; unique_key: string | null };
type Kind = { run(job: Job, now: Date): Promise<unknown>; everySeconds?: number; lockSeconds: number };
const kinds = new Map<string, Kind>();

/** Say how a kind of job is done. `everySeconds` makes it a job that repeats for the whole install. */
export function defineJob(kind: string, options: { everySeconds?: number; lockSeconds?: number }, run: Kind["run"]): void {
  kinds.set(kind, { run, everySeconds: options.everySeconds, lockSeconds: options.lockSeconds ?? 120 });
}
export const jobKinds = (): string[] => [...kinds.keys()];
export const workerName = (): string => `${process.pid}-${crypto.randomBytes(3).toString("hex")}`;

/** Add a one-off job. With a `uniqueKey`, a second job with the same key is not added. Returns its id, or null if it was already there. */
export async function enqueue(kind: string, payload: unknown, options: { accountId?: number; runAt?: Date; uniqueKey?: string; maxAttempts?: number } = {}): Promise<number | null> {
  return sys(async (q) => (await q.query<{ id: number }>(`INSERT INTO jobs (account_id, kind, payload, unique_key, run_at, max_attempts) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (unique_key) DO NOTHING RETURNING id`,
    [options.accountId ?? null, kind, JSON.stringify(payload ?? {}), options.uniqueKey ?? null, options.runAt ?? new Date(), options.maxAttempts ?? 5])).rows[0]?.id ?? null);
}

/** Make sure each repeating kind has its one row. Safe to call from every process at every start. */
export async function ensureRecurring(now = new Date()): Promise<void> {
  for (const [kind, k] of kinds) if (k.everySeconds) await enqueue(kind, {}, { uniqueKey: `every:${kind}`, runAt: now });
}

/**
 * Take one job that is due, or whose worker stopped answering. `FOR UPDATE SKIP LOCKED` is what lets several
 * processes ask at the same moment and each get a different job, or none.
 */
export async function claimJob(worker: string, now = new Date()): Promise<Job | null> {
  const names = jobKinds();
  if (!names.length) return null;
  return sys(async (q) => {
    // A job whose worker has died every time it was allowed to try is given up, so it cannot take the server down for ever.
    await q.query(`UPDATE jobs SET state = 'failed', payload = '{}'::jsonb, locked_by = NULL, locked_until = NULL, last_error = 'the server stopped before this was finished, every time it was tried', finished_at = $1
      WHERE state = 'running' AND locked_until < $1 AND attempts >= max_attempts AND coalesce(unique_key, '') NOT LIKE 'every:%'`, [now]);
    const row = (await q.query<Job & { lock_seconds?: number }>(`
      UPDATE jobs SET state = 'running', locked_by = $1, attempts = attempts + 1, locked_until = $2::timestamptz + interval '1 second' * 120
      WHERE id = (SELECT id FROM jobs WHERE kind = ANY($3::text[]) AND ((state = 'queued' AND run_at <= $2) OR (state = 'running' AND locked_until < $2)) ORDER BY run_at, id FOR UPDATE SKIP LOCKED LIMIT 1)
      RETURNING id, account_id, kind, payload, attempts, max_attempts, unique_key`, [worker, now, names])).rows[0];
    if (!row) return null;
    // The claim lasts as long as this kind of job is given to finish.
    await q.query(`UPDATE jobs SET locked_until = $2::timestamptz + interval '1 second' * $3 WHERE id = $1`, [row.id, now, kinds.get(row.kind)!.lockSeconds]);
    return row;
  });
}

async function settle(job: Job, worker: string, now: Date, outcome: { ok: true; result: unknown } | { ok: false; error: string }): Promise<void> {
  const every = kinds.get(job.kind)?.everySeconds;
  const mine = `id = $1 AND locked_by = $2 AND state = 'running'`; // if the claim ran out and another worker took the job, leave it to them
  await sys(async (q) => {
    if (every) {
      await q.query(`UPDATE jobs SET state = 'queued', run_at = $3::timestamptz + interval '1 second' * $4, attempts = 0, locked_by = NULL, locked_until = NULL, last_error = $5, finished_at = $3 WHERE ${mine}`, [job.id, worker, now, every, outcome.ok ? null : outcome.error]);
    } else if (outcome.ok) {
      await q.query(`UPDATE jobs SET state = 'done', result = $3, payload = '{}'::jsonb, locked_by = NULL, locked_until = NULL, last_error = NULL, finished_at = $4 WHERE ${mine}`, [job.id, worker, JSON.stringify(outcome.result ?? null), now]);
    } else if (job.attempts >= job.max_attempts) {
      await q.query(`UPDATE jobs SET state = 'failed', payload = '{}'::jsonb, locked_by = NULL, locked_until = NULL, last_error = $3, finished_at = $4 WHERE ${mine}`, [job.id, worker, outcome.error, now]);
    } else {
      // Try again later, waiting longer each time: 10 seconds, 20, 40, up to ten minutes.
      await q.query(`UPDATE jobs SET state = 'queued', run_at = $3::timestamptz + interval '1 second' * $4, locked_by = NULL, locked_until = NULL, last_error = $5 WHERE ${mine}`, [job.id, worker, now, Math.min(600, 5 * 2 ** job.attempts), outcome.error]);
    }
  });
}

/** Do the jobs that are due, one after another, up to `limit`. */
export async function runDueJobs(worker: string, now = new Date(), limit = 20): Promise<{ done: number; failed: number }> {
  const out = { done: 0, failed: 0 };
  for (let i = 0; i < limit; i++) {
    const job = await claimJob(worker, now);
    if (!job) break;
    try {
      const result = await kinds.get(job.kind)!.run(job, now);
      await settle(job, worker, now, { ok: true, result });
      out.done++;
    } catch (e) {
      const error = scrub((e as Error)?.message ?? String(e)).slice(0, 500);
      console.error(`[job ${job.kind}]`, error);
      await settle(job, worker, now, { ok: false, error });
      out.failed++;
    }
  }
  return out;
}

/** One account's own job, for a screen that waits on it. Another account's job is simply not found. */
export async function jobFor(accountId: number, id: number): Promise<{ id: number; kind: string; state: string; result: unknown; error: string | null } | null> {
  const r = (await sys((q) => q.query(`SELECT id, kind, state, result, last_error FROM jobs WHERE id = $1 AND account_id = $2`, [id, accountId]))).rows[0];
  return r ? { id: r.id, kind: r.kind, state: r.state, result: r.result, error: r.state === "failed" ? r.last_error : null } : null;
}

/** Finished one-off jobs are kept a week, for anyone looking into what happened, then removed. */
export async function pruneJobs(now = new Date()): Promise<number> {
  return (await sys((q) => q.query(`DELETE FROM jobs WHERE state IN ('done','failed') AND finished_at < $1::timestamptz - interval '7 days' RETURNING id`, [now]))).rows.length;
}

let ticking: ReturnType<typeof setInterval> | null = null;
/** Start working the queue in this process: every two seconds, do what is due. */
export async function startWorker(): Promise<string> {
  const worker = workerName();
  await ensureRecurring();
  let busy = false;
  ticking = setInterval(() => { if (busy) return; busy = true; runDueJobs(worker).catch((e) => console.error("[jobs]", (e as Error)?.message)).finally(() => { busy = false; }); }, 2000);
  ticking.unref();
  return worker;
}
export function stopWorker(): void { if (ticking) clearInterval(ticking); ticking = null; }
