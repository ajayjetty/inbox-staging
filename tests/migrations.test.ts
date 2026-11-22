import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { dropTestDb } from "./helper";

process.env.INBOX_SECRET = "test-secret";
const OLD = readFileSync("tests/fixtures/schema-first-commit.sql", "utf8");
const run = (d: PGlite) => <T>(fn: (db: any) => Promise<T>) => d.transaction((tx) => fn(tx)) as Promise<T>;
const shape = async (d: PGlite) => {
  const cols = (await d.query<any>(`SELECT table_name, column_name, data_type, is_nullable FROM information_schema.columns WHERE table_schema = 'public' ORDER BY 1, 2`)).rows;
  const checks = (await d.query<any>(`SELECT conrelid::regclass::text AS t, conname, pg_get_constraintdef(oid) AS def, convalidated FROM pg_constraint WHERE contype = 'c' AND connamespace = 'public'::regnamespace ORDER BY 1, 2`)).rows;
  const uniques = (await d.query<any>(`SELECT conrelid::regclass::text AS t, pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE contype IN ('u','p') AND connamespace = 'public'::regnamespace ORDER BY 1, 2`)).rows;
  const indexes = (await d.query<any>(`SELECT indexname FROM pg_indexes WHERE schemaname = 'public' ORDER BY 1`)).rows.map((r) => r.indexname);
  return { cols, checks, uniques, indexes };
};
/** A database as the very first version of the server made it, with a little made-up data in it. */
async function oldDatabase(dir?: string): Promise<PGlite> {
  const d = dir ? new PGlite(dir) : new PGlite();
  await d.exec(OLD);
  await d.exec(`
    INSERT INTO accounts (name, chat_key) VALUES ('Old Harbor Bikes', 'old-harbor'), ('Old Quill', 'old-quill');
    INSERT INTO users (account_id, email, name, password_hash) VALUES (1, 'maya@oldharbor.example', 'Maya', 'scrypt$aa$bb'), (2, 'sam@oldquill.example', 'Sam', 'scrypt$cc$dd');
    INSERT INTO customers (account_id, name, email, opt_out_email) VALUES (1, 'Ada Moreno', 'ada.moreno@example.com', true);
    INSERT INTO conversations (account_id, channel, visitor_key, customer_id, visitor_email, subject, status) VALUES (1, 'email', 'k1', 1, 'ada.moreno@example.com', 'Warranty', 'waiting'), (1, 'web', 'k2', NULL, NULL, NULL, 'open'), (2, 'email', 'k3', NULL, 'x@example.com', 'Paper', 'closed');
    INSERT INTO messages (account_id, conversation_id, sender, body) VALUES (1, 1, 'customer', 'How long is the warranty?'), (1, 1, 'person', 'Five years on frames.'), (2, 3, 'customer', 'Do you sell A3 paper?');
    INSERT INTO drafts (account_id, conversation_id, body, made_by, status) VALUES (1, 1, 'Five years.', 'model', 'sent');
    INSERT INTO audit (account_id, actor, action, conversation_id, detail) VALUES (1, 'customer', 'message_in', 1, '{"channel":"email"}'), (1, 'model', 'draft_made', 1, '{"draftId":1}'), (1, 'person:1', 'sent', 1, '{}'), (2, 'customer', 'message_in', 3, '{"channel":"email"}');
  `);
  return d;
}

describe("building a new database and upgrading an old one (task 175)", () => {
  it("a new database gets every table, is marked with the latest step, and a second start does nothing", async () => {
    const { migrate, LATEST } = await import("../src/server/migrations");
    const d = new PGlite();
    const first = await migrate(run(d));
    expect(first).toMatchObject({ from: 0, to: LATEST, notes: [] });
    expect(first.ran.length).toBe(LATEST);
    expect((await shape(d)).cols.length).toBeGreaterThan(300);
    const again = await migrate(run(d));
    expect(again).toMatchObject({ from: LATEST, to: LATEST, ran: [], notes: [] });
    expect((await d.query<any>(`SELECT version FROM schema_migrations ORDER BY 1`)).rows.map((r) => r.version)).toEqual(Array.from({ length: LATEST }, (_, i) => i + 1));
    await d.close();
  });

  it("a database from the first version of the server is upgraded to exactly the shape a new one has, with its data kept", async () => {
    const { migrate } = await import("../src/server/migrations");
    const { wallSql } = await import("../src/server/db");
    const fresh = new PGlite(), old = await oldDatabase();
    await migrate(run(fresh));
    const before = await shape(old);
    expect(before.cols.length).toBeLessThan(120); // it really is an old, small schema
    const out = await migrate(run(old));
    expect(out.from).toBe(0);
    const want = await shape(fresh), got = await shape(old);
    // Every column a new database has, with the same type and the same "must have a value".
    const key = (c: any) => `${c.table_name}.${c.column_name} ${c.data_type} ${c.is_nullable}`;
    const missing = want.cols.map(key).filter((k) => !got.cols.map(key).includes(k));
    expect(missing).toEqual([]);
    // And nothing a new database does not have (apart from the table that counts the steps, which both have).
    expect(got.cols.map(key).filter((k) => !want.cols.map(key).includes(k))).toEqual([]);
    // The same rules on values, all of them enforced.
    const rule = (c: any) => `${c.t}.${c.conname} ${c.def} ${c.convalidated}`;
    expect(got.checks.map(rule)).toEqual(want.checks.map(rule));
    expect(got.uniques.map((u: any) => `${u.t} ${u.def}`).sort()).toEqual(want.uniques.map((u: any) => `${u.t} ${u.def}`).sort());
    expect(got.indexes).toEqual(want.indexes);
    // The data is still there, and the one value the new rules do not allow was carried over.
    expect((await old.query<any>(`SELECT id, status FROM conversations ORDER BY id`)).rows).toEqual([{ id: 1, status: "waiting_us" }, { id: 2, status: "open" }, { id: 3, status: "closed" }]);
    expect((await old.query<any>(`SELECT body FROM messages ORDER BY id`)).rows.map((r) => r.body)).toEqual(["How long is the warranty?", "Five years on frames.", "Do you sell A3 paper?"]);
    expect((await old.query<any>(`SELECT email, role, active, totp_enabled FROM users ORDER BY id`)).rows[0]).toEqual({ email: "maya@oldharbor.example", role: "owner", active: true, totp_enabled: false });
    expect((await old.query<any>(`SELECT opt_out_email, email_bounced, fields FROM customers`)).rows[0]).toEqual({ opt_out_email: true, email_bounced: false, fields: {} });
    // New rules now hold on the old tables.
    await expect(old.query(`INSERT INTO conversations (account_id, channel, visitor_key, status) VALUES (1, 'web', 'k9', 'waiting')`)).rejects.toThrow(/check/i);
    await old.query(`INSERT INTO conversations (account_id, channel, visitor_key, status) VALUES (1, 'whatsapp', 'k9', 'waiting_customer')`);
    // The wall goes up on every table, old and new.
    await old.exec(wallSql());
    const forced = (await old.query<any>(`SELECT relname FROM pg_class WHERE relrowsecurity AND relforcerowsecurity`)).rows.map((r) => r.relname);
    const { WALLED_TABLES } = await import("../src/server/schema");
    for (const t of WALLED_TABLES) expect(forced, t).toContain(t);
    await fresh.close(); await old.close();
  });

  it("audit rows written before the tamper check existed are sealed at the upgrade, and the check then holds them", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "inbox-upgrade-"));
    try {
      await (await oldDatabase(dir)).close();
      const { openDb, closeDb, migrationReport } = await import("../src/server/db");
      const { verifyAudit, audit } = await import("../src/server/audit");
      await closeDb();
      await openDb(dir);
      expect(migrationReport().notes).toEqual(["3 audit row(s) of account 1 written before the tamper check existed were sealed as they stood", "1 audit row(s) of account 2 written before the tamper check existed were sealed as they stood"]);
      expect(await verifyAudit(1)).toMatchObject({ ok: true, rows: 3 });
      expect(await verifyAudit(2)).toMatchObject({ ok: true, rows: 1 });
      // New rows join the same chain.
      await audit(1, { kind: "system" }, "settings_saved", null, { after: "upgrade" });
      expect(await verifyAudit(1)).toMatchObject({ ok: true, rows: 4 });
      // A sealed old row that is then edited is caught like any other.
      const { sys } = await import("../src/server/db");
      await sys((q) => q.query(`UPDATE audit SET actor = 'someone else' WHERE id = 2`));
      expect(await verifyAudit(1)).toMatchObject({ ok: false, firstBadId: 2 });
      // The wall is up: account 2 cannot see account 1's rows.
      const { withAccount } = await import("../src/server/db");
      expect((await withAccount(2, (q) => q.query(`SELECT 1 FROM messages`))).rows.length).toBe(1);
      expect((await withAccount(1, (q) => q.query(`SELECT 1 FROM messages`))).rows.length).toBe(2);
      // Opening it again changes nothing.
      await closeDb(); await openDb(dir);
      expect(migrationReport()).toMatchObject({ ran: [], notes: [] });
      await closeDb();
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  // Only when the tests are pointed at a Postgres server (INBOX_TEST_DATABASE_URL): the same upgrade, there.
  it.runIf(!!process.env.INBOX_TEST_DATABASE_URL)("on a Postgres server: the first version's database upgrades to the shape of a new one, as an ordinary role", async () => {
    const pg = (await import("pg")).default;
    const admin = new URL(process.env.INBOX_TEST_DATABASE_URL!);
    const names = [`inbox_up_old_${Date.now()}`, `inbox_up_new_${Date.now()}`];
    const onAdmin = async (sql: string) => { const c = new pg.Client({ connectionString: admin.href }); await c.connect(); try { await c.query(sql); } finally { await c.end(); } };
    const { migrate } = await import("../src/server/migrations");
    const { wallSql } = await import("../src/server/db");
    const open = async (name: string) => { const u = new URL(admin.href); u.pathname = `/${name}`; const c = new pg.Client({ connectionString: u.href }); await c.connect(); return c; };
    const inTx = (c: any) => async <T>(fn: (db: any) => Promise<T>): Promise<T> => { await c.query("BEGIN"); try { const out = await fn({ query: (q: string, p?: unknown[]) => c.query(q, p), exec: (q: string) => c.query(q) }); await c.query("COMMIT"); return out; } catch (e) { await c.query("ROLLBACK"); throw e; } };
    const cols = async (c: any) => (await c.query(`SELECT table_name || '.' || column_name || ' ' || data_type || ' ' || is_nullable AS k FROM information_schema.columns WHERE table_schema = 'public' ORDER BY 1`)).rows.map((r: any) => r.k);
    const checks = async (c: any) => (await c.query(`SELECT conrelid::regclass::text || '.' || conname || ' ' || pg_get_constraintdef(oid) || ' ' || convalidated AS k FROM pg_constraint WHERE contype = 'c' AND connamespace = 'public'::regnamespace ORDER BY 1`)).rows.map((r: any) => r.k);
    for (const n of names) await onAdmin(`CREATE DATABASE ${n}`);
    const old = await open(names[0]), fresh = await open(names[1]);
    try {
      await old.query(OLD);
      await old.query(`INSERT INTO accounts (name, chat_key) VALUES ('Old Harbor Bikes', 'old-harbor'); INSERT INTO conversations (account_id, channel, visitor_key, status) VALUES (1, 'email', 'k1', 'waiting'); INSERT INTO audit (account_id, actor, action, detail) VALUES (1, 'customer', 'message_in', '{"channel":"email"}')`);
      const out = await migrate(inTx(old));
      await migrate(inTx(fresh));
      expect(out.notes).toEqual(["1 audit row(s) of account 1 written before the tamper check existed were sealed as they stood"]);
      expect(await cols(old)).toEqual(await cols(fresh));
      expect(await checks(old)).toEqual(await checks(fresh));
      expect((await old.query(`SELECT status FROM conversations`)).rows).toEqual([{ status: "waiting_us" }]);
      await old.query(wallSql());
      // As the app role, with no account named, nothing can be read; with the account named, its row can.
      await old.query("BEGIN"); await old.query("SET LOCAL ROLE inbox_app");
      expect((await old.query(`SELECT 1 FROM conversations`)).rows.length).toBe(0);
      await old.query(`SELECT set_config('app.account_id', '1', true)`);
      expect((await old.query(`SELECT 1 FROM conversations`)).rows.length).toBe(1);
      await old.query("ROLLBACK");
      expect((await old.query(`SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user`)).rows[0]).toEqual({ rolsuper: false, rolbypassrls: false });
    } finally { await old.end(); await fresh.end(); for (const n of names) await dropTestDb(onAdmin, n); }
  });

  it("a step that fails changes nothing, and the next start tries it again", async () => {
    const { migrate, MIGRATIONS, LATEST } = await import("../src/server/migrations");
    const d = new PGlite(), next = LATEST + 1;
    await migrate(run(d));
    const broken = [...MIGRATIONS, { version: next, name: "a step that goes wrong half way", up: async (db: any) => { await db.exec(`CREATE TABLE half_done (id int)`); await db.exec(`INSERT INTO half_done VALUES (1)`); await db.exec(`SELECT * FROM a_table_that_is_not_there`); } }];
    await expect(migrate(run(d), broken)).rejects.toThrow(/a_table_that_is_not_there/);
    expect((await d.query(`SELECT 1 FROM information_schema.tables WHERE table_name = 'half_done'`)).rows.length).toBe(0);
    expect((await d.query<any>(`SELECT max(version) AS v FROM schema_migrations`)).rows[0].v).toBe(LATEST);
    const fixed = [...MIGRATIONS, { version: next, name: "the same step, fixed", up: async (db: any, notes: string[]) => { await db.exec(`CREATE TABLE half_done (id int)`); notes.push("made half_done"); } }];
    expect(await migrate(run(d), fixed)).toMatchObject({ from: LATEST, to: next, ran: [`${next}: the same step, fixed`], notes: ["made half_done"] });
    await d.close();
  });

  it("a database from a newer copy of Inbox is refused and left untouched (task 182)", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "inbox-newer-"));
    try {
      const { migrate, LATEST } = await import("../src/server/migrations");
      const d = new PGlite(dir);
      await migrate(run(d));
      await d.exec(`INSERT INTO schema_migrations (version, name) VALUES (${LATEST + 5}, 'a step from the future'); CREATE TABLE from_the_future (id int);`);
      await d.close();
      const { openDb, closeDb } = await import("../src/server/db");
      await closeDb();
      await expect(openDb(dir)).rejects.toThrow(new RegExp(`newer copy of Inbox \\(step ${LATEST + 5}\\)\\. This copy knows up to step ${LATEST}\\. Upgrade the code\\. Nothing was changed\\.`));
      const again = new PGlite(dir);
      expect((await again.query<any>(`SELECT max(version) AS v FROM schema_migrations`)).rows[0].v).toBe(LATEST + 5);
      expect((await again.query(`SELECT 1 FROM information_schema.tables WHERE table_name = 'from_the_future'`)).rows.length).toBe(1);
      await again.close();
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it("the first step is frozen: a change to the schema must be a new numbered step", async () => {
    const { SCHEMA_SQL } = await import("../src/server/schema");
    const { MIGRATIONS } = await import("../src/server/migrations");
    const print = createHash("sha256").update(SCHEMA_SQL).digest("hex").slice(0, 16);
    // If this fails you edited schema.ts. Put it back, and add a step to MIGRATIONS in migrations.ts instead:
    // a database that has already had step 1 will never run it again, so an edit there reaches nobody.
    expect(print).toBe("a30f825cf6e5603b");
    expect(MIGRATIONS.map((m) => m.version)).toEqual(MIGRATIONS.map((_, i) => i + 1));
  });
});
