/**
 * Is the database there, and a few whole-install counts for the metrics address. These look across accounts, so they
 * use `sys`; they return numbers only, never a row, a name or a word a customer wrote.
 */
import { sys } from "./db";

const withTimeout = <T>(p: Promise<T>, ms: number): Promise<T> => Promise.race([p, new Promise<T>((_r, no) => setTimeout(() => no(new Error("timed out")), ms).unref())]);

export const databaseOk = (): Promise<boolean> => withTimeout(sys((q) => q.query(`SELECT 1`)), 3000).then(() => true, () => false);

export async function systemCounts(): Promise<Record<string, number>> {
  const n = async (q: { query(sql: string): Promise<{ rows: Array<Record<string, unknown>> }> }, sql: string) => Number((await q.query(sql)).rows[0].n);
  const got = await withTimeout(sys(async (q) => ({
    inbox_schema_step: await n(q, `SELECT max(version) AS n FROM schema_migrations`),
    inbox_accounts: await n(q, `SELECT count(*)::int AS n FROM accounts`),
    inbox_conversations_open: await n(q, `SELECT count(*)::int AS n FROM conversations WHERE status NOT IN ('solved','closed')`),
    inbox_drafts_waiting: await n(q, `SELECT count(*)::int AS n FROM drafts WHERE status = 'waiting'`),
  })), 3000).catch(() => null);
  return got ? { inbox_database_ok: 1, ...got } : { inbox_database_ok: 0 };
}
