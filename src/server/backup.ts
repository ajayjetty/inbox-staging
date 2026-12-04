/**
 * Backup and restore.
 *
 * A backup is one compressed file: a first line that says what it is, then one line per row. The database itself
 * turns each row into JSON and back, so dates, files and lists come back exactly as they were. Because it is rows and
 * not database files, the same backup restores into either kind of database: it is also how to move from the
 * built-in database to a Postgres server.
 *
 * The whole backup is read in one transaction, so it is a picture of one moment even while the desk is in use.
 *
 * A backup holds everything, in the clear: customer messages, addresses, and keys in their encrypted form. Keep it
 * as carefully as the database. The encrypted keys in it open only with the same INBOX_SECRET.
 *
 * Not in a backup: who is signed in right now, half-finished single sign-on, and queued background jobs.
 */
import { createReadStream, createWriteStream } from "node:fs";
import { createInterface } from "node:readline";
import { createGunzip, createGzip } from "node:zlib";
import { once } from "node:events";
import { sys, type Q } from "./db";
import { LATEST, MIGRATIONS } from "./migrations";

const SKIP = new Set(["schema_migrations", "sessions", "sso_states", "jobs"]);
type TableInfo = { name: string; columns: string[]; key: string[]; selfRefs: string[]; needs: string[] };

/** Every table, with its columns, its key, and which tables must be filled before it. Parents come first. */
export async function tablesInOrder(q: Q): Promise<TableInfo[]> {
  const names = (await q.query<{ t: string }>(`SELECT table_name AS t FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY 1`)).rows.map((r) => r.t).filter((t) => !SKIP.has(t));
  const cols = (await q.query<{ t: string; c: string }>(`SELECT table_name AS t, column_name AS c FROM information_schema.columns WHERE table_schema = 'public' AND is_generated = 'NEVER' ORDER BY table_name, ordinal_position`)).rows;
  const keys = (await q.query<{ t: string; c: string }>(`SELECT c.conrelid::regclass::text AS t, a.attname AS c FROM pg_constraint c JOIN unnest(c.conkey) WITH ORDINALITY AS k(attnum, ord) ON true JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.attnum WHERE c.contype = 'p' AND c.connamespace = 'public'::regnamespace ORDER BY 1, k.ord`)).rows;
  const fks = (await q.query<{ t: string; parent: string; c: string }>(`SELECT c.conrelid::regclass::text AS t, c.confrelid::regclass::text AS parent, a.attname AS c FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1] WHERE c.contype = 'f' AND c.connamespace = 'public'::regnamespace`)).rows;
  const info = new Map<string, TableInfo>(names.map((name) => [name, {
    name, columns: cols.filter((c) => c.t === name).map((c) => c.c), key: keys.filter((k) => k.t === name).map((k) => k.c),
    selfRefs: fks.filter((f) => f.t === name && f.parent === name).map((f) => f.c),
    needs: [...new Set(fks.filter((f) => f.t === name && f.parent !== name && names.includes(f.parent)).map((f) => f.parent))],
  }]));
  const out: TableInfo[] = [], done = new Set<string>();
  while (out.length < info.size) {
    const ready = [...info.values()].filter((t) => !done.has(t.name) && t.needs.every((n) => done.has(n)));
    if (!ready.length) throw new Error("The tables refer to each other in a circle, so no order to restore them in could be found.");
    for (const t of ready) { out.push(t); done.add(t.name); }
  }
  return out;
}

export type BackupSummary = { step: number; madeAt: string; tables: Record<string, number>; rows: number };

/** Write a backup of everything to `file`. */
export async function backupTo(file: string): Promise<BackupSummary> {
  const zip = createGzip(), to = createWriteStream(file, { mode: 0o600 });
  zip.pipe(to);
  const write = async (line: unknown) => { if (!zip.write(JSON.stringify(line) + "\n")) await once(zip, "drain"); };
  const summary: BackupSummary = { step: 0, madeAt: new Date().toISOString(), tables: {}, rows: 0 };
  try {
    await sys(async (q) => {
      // One picture of one moment, however long the reading takes.
      await q.query(`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ`);
      await q.query(`SET LOCAL TIME ZONE 'UTC'`);
      summary.step = Number((await q.query<{ v: number }>(`SELECT max(version) AS v FROM schema_migrations`)).rows[0].v);
      const tables = await tablesInOrder(q);
      await write({ inbox_backup: 1, step: summary.step, made_at: summary.madeAt, tables: tables.map((t) => t.name) });
      for (const t of tables) {
        const list = t.columns.map((c) => `"${c}"`).join(", "), order = (t.key.length ? t.key : t.columns).map((c) => `"${c}"`).join(", ");
        let n = 0;
        for (let offset = 0; ; offset += 500) {
          const rows = (await q.query<{ r: unknown }>(`SELECT row_to_json(x) AS r FROM (SELECT ${list} FROM ${t.name} ORDER BY ${order} LIMIT 500 OFFSET ${offset}) x`)).rows;
          for (const { r } of rows) await write({ t: t.name, r });
          n += rows.length;
          if (rows.length < 500) break;
        }
        summary.tables[t.name] = n; summary.rows += n;
      }
      await write({ end: true, rows: summary.rows });
    });
  } finally { zip.end(); await once(to, "close"); }
  return summary;
}

/**
 * Put a backup into this database. The database must be empty of accounts: a restore never mixes with or replaces
 * what is there. Either all of it goes in or none of it does.
 */
export async function restoreFrom(file: string): Promise<BackupSummary> {
  const summary: BackupSummary = { step: 0, madeAt: "", tables: {}, rows: 0 };
  let ended = false;
  await sys(async (q) => {
    if (Number((await q.query<{ n: number }>(`SELECT count(*)::int AS n FROM accounts`)).rows[0].n) > 0) throw new Error("This database already has accounts in it. A backup is restored only into an empty database. Nothing was changed.");
    const tables = new Map((await tablesInOrder(q)).map((t) => [t.name, t]));
    const later: Array<{ t: TableInfo; row: Record<string, unknown> }> = [];
    let first = true;
    // The file is opened here, with nothing awaited between opening it and reading it: a reader opened earlier
    // would let lines go by unread while the database was being asked about its tables.
    const lines = createInterface({ input: createReadStream(file).pipe(createGunzip()), crlfDelay: Infinity });
    for await (const line of lines) {
      if (!line.trim()) continue;
      const item = JSON.parse(line);
      if (first) {
        first = false;
        if (item.inbox_backup !== 1) throw new Error("This file is not an Inbox backup.");
        if (item.step > LATEST) throw new Error(`This backup was made by a newer copy of Inbox (step ${item.step}). This copy knows up to step ${LATEST}. Upgrade the code first. Nothing was changed.`);
        summary.step = item.step; summary.madeAt = item.made_at;
        continue;
      }
      if (item.end) { ended = true; if (item.rows !== summary.rows) throw new Error(`The backup says it holds ${item.rows} rows but ${summary.rows} were read. It is damaged. Nothing was changed.`); continue; }
      const t = tables.get(item.t);
      if (!t) continue; // a table this copy no longer has
      const row = item.r as Record<string, unknown>, columns = t.columns.filter((c) => c in row);
      // A row that points at another row of its own table (a merged ticket, say) goes in without the pointer first.
      const held = t.selfRefs.filter((c) => row[c] != null);
      const now = columns.filter((c) => !held.includes(c)).map((c) => `"${c}"`).join(", ");
      await q.query(`INSERT INTO ${t.name} (${now}) SELECT ${now} FROM jsonb_populate_record(NULL::${t.name}, $1::jsonb)`, [JSON.stringify(row)]);
      if (held.length) later.push({ t, row });
      summary.tables[t.name] = (summary.tables[t.name] ?? 0) + 1; summary.rows++;
    }
    if (!ended) throw new Error("The backup stops before its end. It is damaged or was cut short. Nothing was changed.");
    for (const { t, row } of later) {
      const set = t.selfRefs.filter((c) => row[c] != null).map((c) => `"${c}" = p."${c}"`).join(", "), where = t.key.map((k) => `x."${k}" = p."${k}"`).join(" AND ");
      await q.query(`UPDATE ${t.name} x SET ${set} FROM jsonb_populate_record(NULL::${t.name}, $1::jsonb) p WHERE ${where}`, [JSON.stringify(row)]);
    }
    // Rows from before a later step are brought up to date the same way an upgrade would have done it.
    for (const s of MIGRATIONS) if (s.version > summary.step) await s.data?.(q, []);
    // Numbering carries on from where it was, so the next new row does not collide with a restored one.
    for (const t of tables.values()) for (const c of t.columns) {
      const seq = (await q.query<{ s: string | null }>(`SELECT pg_get_serial_sequence($1, $2) AS s`, [t.name, c])).rows[0].s;
      if (seq) await q.query(`SELECT setval($1, greatest((SELECT coalesce(max("${c}"), 0) FROM ${t.name}), 1), (SELECT count(*) > 0 FROM ${t.name}))`, [seq]);
    }
  });
  return summary;
}
