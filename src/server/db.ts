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
import { WALLED_TABLES } from "./schema";
import { HIDDEN_ON_ERASE, migrate, type MigrateResult, type Raw } from "./migrations";

export type Row = Record<string, any>;
export type Q = { query<T = Row>(sql: string, params?: unknown[]): Promise<{ rows: T[] }> };

/**
 * Where the data lives. Two choices behind one shape:
 *  - built in (PGlite: Postgres inside this process, in a folder or in memory), the default, nothing to install;
 *  - a Postgres server, when DATABASE_URL is set. The same SQL, the same row rules, many connections.
 */
type Backend = { kind: "built-in" | "server"; transaction<T>(fn: (tx: Raw) => Promise<T>): Promise<T>; exec(sql: string): Promise<void>; close(): Promise<void> };

let db: Backend | null = null;
let lastMigration: MigrateResult = { from: 0, to: 0, ran: [], notes: [] };
/** What the last start did to the database: which steps ran and anything worth telling the person who runs it. */
export const migrationReport = (): MigrateResult => lastMigration;
export const databaseKind = (): "built-in" | "server" | "closed" => db?.kind ?? "closed";

function builtIn(dir: string): Backend {
  const lite = dir ? new PGlite(dir) : new PGlite();
  return { kind: "built-in", transaction: (fn) => lite.transaction((tx) => fn(tx as unknown as Raw)) as Promise<any>, exec: async (sql) => { await lite.exec(sql); }, close: () => lite.close() };
}

async function server(url: string): Promise<Backend> {
  const pg = (await import("pg")).default;
  // Whole numbers that Postgres counts in 64 bits (a count(*), say) come back as numbers, as the built-in database gives them.
  pg.types.setTypeParser(20, (v: string) => Number(v));
  const pool = new pg.Pool({ connectionString: url, max: ENV.databasePool, idleTimeoutMillis: 30_000 });
  pool.on("error", (e: Error) => console.error("[database]", e.message));
  const transaction = async <T>(fn: (tx: Raw) => Promise<T>): Promise<T> => {
    const client = await pool.connect();
    const tx: Raw = { query: (sql, params) => client.query(sql, params as unknown[]) as Promise<any>, exec: (sql) => client.query(sql) };
    try {
      await client.query("BEGIN");
      const out = await fn(tx);
      await client.query("COMMIT");
      return out;
    } catch (e) { await client.query("ROLLBACK").catch(() => undefined); throw e; }
    finally { client.release(); }
  };
  return { kind: "server", transaction, exec: async (sql) => { await pool.query(sql); }, close: () => pool.end() };
}

/** Open the database: the server named by DATABASE_URL, or else the built-in one in `dir` (in memory when empty). */
export async function openDb(dir: string = ENV.dataDir): Promise<void> {
  if (db) return;
  const made = ENV.databaseUrl ? await server(ENV.databaseUrl) : builtIn(dir);
  // Build a new database or upgrade an old one, then put the wall up. Both are safe to run at every start.
  try {
    lastMigration = await migrate((fn) => made.transaction(fn));
    await made.transaction((tx) => tx.exec(wallSql()));
    await checkWall(made);
  } catch (e) { await made.close().catch(() => undefined); throw e; }
  if (lastMigration.ran.length && lastMigration.from > 0) console.log(`[database] upgraded from step ${lastMigration.from} to ${lastMigration.to}`);
  for (const n of lastMigration.notes) console.log(`[database] ${n}`);
  db = made;
}

export async function closeDb(): Promise<void> {
  const was = db;
  db = null;
  if (was) await was.close();
}

/**
 * Before any request is served: prove on this very database that the wall stands. The application role must see
 * nothing with no account named, and must be a different role from the one that owns the tables. A server set up
 * so that this fails (for instance, the app made to connect as a role that skips row rules) does not start.
 */
async function checkWall(b: Backend): Promise<void> {
  const asApp = <T>(fn: (tx: Raw) => Promise<T>) => b.transaction(async (tx) => { await tx.query(`SET LOCAL ROLE inbox_app`); return fn(tx); });
  const who = await asApp(async (tx) => (await tx.query<{ u: string; skips: boolean }>(`SELECT current_user AS u, (SELECT rolsuper OR rolbypassrls FROM pg_roles WHERE rolname = current_user) AS skips`)).rows[0]);
  if (who.u !== "inbox_app" || who.skips) throw new Error("The database role the app uses (inbox_app) can skip row rules. Inbox will not start like this.");
  // Each look is its own transaction: a refused read ends the transaction it was in.
  const signIn = await asApp((tx) => tx.query(`SELECT 1 FROM users LIMIT 1`)).then(() => true, () => false);
  if (signIn) throw new Error("The wall between accounts is not standing on this database: the app role can read the sign-in tables. Inbox will not start like this.");
  const rows = (await asApp((tx) => tx.query(`SELECT 1 FROM conversations LIMIT 1`))).rows.length + (await asApp((tx) => tx.query(`SELECT 1 FROM messages LIMIT 1`))).rows.length;
  if (rows) throw new Error("The wall between accounts is not standing on this database: the app role can read rows with no account named. Inbox will not start like this.");
}

/** The row rules. Built from one list so a new table cannot be left outside the wall by accident. */
export function wallSql(): string {
  const parts: string[] = [
    `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'inbox_app') THEN CREATE ROLE inbox_app NOLOGIN; END IF; END $$;`,
    `GRANT USAGE ON SCHEMA public TO inbox_app;`,
    `GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO inbox_app;`,
    // On a server, the role that owns the tables must be allowed to act as the app role. (The built-in database's
    // one user may do anything, and a role that made inbox_app can already act as it.)
    `DO $$ BEGIN EXECUTE format('GRANT inbox_app TO %I', current_user); EXCEPTION WHEN OTHERS THEN NULL; END $$;`,
  ];
  for (const t of WALLED_TABLES) {
    parts.push(
      `GRANT SELECT, INSERT, UPDATE, DELETE ON ${t} TO inbox_app;`,
      `ALTER TABLE ${t} ENABLE ROW LEVEL SECURITY;`,
      `ALTER TABLE ${t} FORCE ROW LEVEL SECURITY;`,
      `DROP POLICY IF EXISTS wall ON ${t};`,
      `CREATE POLICY wall ON ${t} USING (account_id = nullif(current_setting('app.account_id', true), '')::int) WITH CHECK (account_id = nullif(current_setting('app.account_id', true), '')::int);`,
      // The role that owns the tables reads across accounts for the few lookups made before an account is known
      // (\`sys\`). On the built-in database it could anyway; on a server this rule is what lets an ordinary owner role
      // do it, with no need for a superuser. The app role is not that role, so this rule never applies to it.
      `DROP POLICY IF EXISTS owner_all ON ${t};`,
      `CREATE POLICY owner_all ON ${t} TO CURRENT_USER USING (true) WITH CHECK (true);`,
    );
  }
  // The app role cannot read the sign-in tables. Routing needs one fact from them: is this person, on this account,
  // still switched on? This answers yes or no for the account named in the transaction and tells nothing else.
  parts.push(`CREATE OR REPLACE FUNCTION person_is_active(who int) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$ SELECT EXISTS (SELECT 1 FROM users WHERE id = who AND active AND account_id = nullif(current_setting('app.account_id', true), '')::int) $f$;`);
  // The test is on current_user, not "TO inbox_app": on a server the owner role is a member of inbox_app, and a policy
  // "TO" a role also binds its members, which would stop the owner from erasing or purging.
  // A person being erased is invisible to the application from that moment, on every read path, by the database itself.
  for (const t of HIDDEN_ON_ERASE) parts.push(`DROP POLICY IF EXISTS not_erased ON ${t};`, `CREATE POLICY not_erased ON ${t} AS RESTRICTIVE USING (erased_at IS NULL OR current_user <> 'inbox_app') WITH CHECK (erased_at IS NULL OR current_user <> 'inbox_app');`);
  return parts.join("\n");
}

/** Run `fn` inside one transaction that can see only this account's rows. */
export async function withAccount<T>(accountId: number, fn: (q: Q) => Promise<T>): Promise<T> {
  if (!Number.isInteger(accountId) || accountId <= 0) throw new Error("withAccount needs a real account id");
  await openDb();
  return db!.transaction(async (tx) => {
    await tx.query(`SET LOCAL ROLE inbox_app`);
    await tx.query(`SELECT set_config('app.account_id', $1, true)`, [String(accountId)]);
    return fn(tx);
  });
}

/** No account, rules bypassed. Only for lookups made before an account is known. See the allow list in the wall test. */
export async function sys<T>(fn: (q: Q) => Promise<T>): Promise<T> {
  await openDb();
  return db!.transaction(async (tx) => fn(tx));
}

/** For the wall test only: the app role with NO account named. It must see nothing. */
export async function asAppWithNoAccount<T>(fn: (q: Q) => Promise<T>): Promise<T> {
  await openDb();
  return db!.transaction(async (tx) => {
    await tx.query(`SET LOCAL ROLE inbox_app`);
    return fn(tx);
  });
}
