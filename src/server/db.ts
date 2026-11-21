/**
 * The database, and the wall between accounts.
 *
 * Postgres runs inside Node (PGlite), so there is nothing to install. Every table that holds an account's data has
 * row rules: a query sees only the rows of the account named for that transaction. The app's own queries run as the
 * role `inbox_app`, which cannot switch the rules off. `withAccount` is the only way application code reads or writes
 * an account's rows. `sys` (no account, rules bypassed) is for the few lookups that happen before an account is known
 * (a sign-in, a chat key, a phone line); `tests/wall.test.ts` holds the list of files allowed to use it.
 */
import { PGlite } from "@electric-sql/pglite";
import { ENV } from "./env";
import { SCHEMA_SQL, WALLED_TABLES } from "./schema";

export type Row = Record<string, any>;
export type Q = { query<T = Row>(sql: string, params?: unknown[]): Promise<{ rows: T[] }> };

let db: PGlite | null = null;

export async function openDb(dir: string = ENV.dataDir): Promise<PGlite> {
  if (db) return db;
  const made = dir ? new PGlite(dir) : new PGlite();
  await made.exec(SCHEMA_SQL);
  await made.exec(wallSql());
  db = made;
  return made;
}

export async function closeDb(): Promise<void> {
  const was = db;
  db = null;
  if (was) await was.close();
}

/** The row rules. Built from one list so a new table cannot be left outside the wall by accident. */
export function wallSql(): string {
  const parts: string[] = [
    `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'inbox_app') THEN CREATE ROLE inbox_app NOLOGIN; END IF; END $$;`,
    `GRANT USAGE ON SCHEMA public TO inbox_app;`,
    `GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO inbox_app;`,
  ];
  for (const t of WALLED_TABLES) {
    parts.push(
      `GRANT SELECT, INSERT, UPDATE, DELETE ON ${t} TO inbox_app;`,
      `ALTER TABLE ${t} ENABLE ROW LEVEL SECURITY;`,
      `ALTER TABLE ${t} FORCE ROW LEVEL SECURITY;`,
      `DROP POLICY IF EXISTS wall ON ${t};`,
      `CREATE POLICY wall ON ${t} USING (account_id = nullif(current_setting('app.account_id', true), '')::int) WITH CHECK (account_id = nullif(current_setting('app.account_id', true), '')::int);`,
    );
  }
  return parts.join("\n");
}

/** Run `fn` inside one transaction that can see only this account's rows. */
export async function withAccount<T>(accountId: number, fn: (q: Q) => Promise<T>): Promise<T> {
  if (!Number.isInteger(accountId) || accountId <= 0) throw new Error("withAccount needs a real account id");
  const d = await openDb();
  return d.transaction(async (tx) => {
    await tx.query(`SET LOCAL ROLE inbox_app`);
    await tx.query(`SELECT set_config('app.account_id', $1, true)`, [String(accountId)]);
    return fn(tx as unknown as Q);
  }) as Promise<T>;
}

/** No account, rules bypassed. Only for lookups made before an account is known. See the allow list in the wall test. */
export async function sys<T>(fn: (q: Q) => Promise<T>): Promise<T> {
  const d = await openDb();
  return d.transaction(async (tx) => fn(tx as unknown as Q)) as Promise<T>;
}

/** For the wall test only: the app role with NO account named. It must see nothing. */
export async function asAppWithNoAccount<T>(fn: (q: Q) => Promise<T>): Promise<T> {
  const d = await openDb();
  return d.transaction(async (tx) => {
    await tx.query(`SET LOCAL ROLE inbox_app`);
    return fn(tx as unknown as Q);
  }) as Promise<T>;
}
