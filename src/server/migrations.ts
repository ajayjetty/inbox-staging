/**
 * Building a new database and upgrading an old one.
 *
 * The database remembers which numbered steps it has had (`schema_migrations`). At every start the steps it has not
 * had are run, in order, each inside one transaction: a step that fails leaves the database as it was.
 *
 * Step 1 is the whole schema as it stood when this file was written. On an empty database it creates everything. On
 * a database made by any earlier copy of Inbox (before steps were counted) it brings the tables up to that same
 * schema: missing tables, missing columns, rules on values that have changed, and the audit chain for rows written
 * before the chain existed.
 *
 * From here on the schema in schema.ts is frozen (a test holds its fingerprint). A change to the database is a new
 * numbered step added below, never an edit to an old one.
 */
import { createHash } from "node:crypto";
import { SCHEMA_SQL } from "./schema";

export type Raw = { query<T = Record<string, any>>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>; exec(sql: string): Promise<unknown> };
/** `data` is the part of a step that changes existing rows. It is run again after restoring a backup made before that step. */
export type Migration = { version: number; name: string; up(db: Raw, notes: string[]): Promise<void>; data?(db: Pick<Raw, "query">, notes: string[]): Promise<void> };

/** Split SQL into statements and a column list into columns: on the separator, outside brackets and quotes. */
function splitTop(text: string, sep: string): string[] {
  const out: string[] = []; let depth = 0, quote = false, cur = "";
  for (const ch of text) {
    if (ch === "'") quote = !quote;
    if (!quote) { if (ch === "(") depth++; else if (ch === ")") depth--; }
    if (ch === sep && depth === 0 && !quote) { out.push(cur); cur = ""; } else cur += ch;
  }
  if (cur.trim()) out.push(cur);
  return out.map((s) => s.trim()).filter(Boolean);
}
type TableDef = { name: string; columns: Array<{ name: string; def: string; check: string | null }>; uniques: string[][] };
export function tablesIn(sql: string): { tables: TableDef[]; others: string[]; creates: string[] } {
  const tables: TableDef[] = [], others: string[] = [], creates: string[] = [];
  for (const st of splitTop(sql.replace(/^\s*--.*$/gm, ""), ";")) {
    const m = /^CREATE TABLE IF NOT EXISTS (\w+)\s*\(([\s\S]*)\)$/.exec(st);
    if (!m) { others.push(st); continue; }
    creates.push(st);
    const t: TableDef = { name: m[1], columns: [], uniques: [] };
    for (const part of splitTop(m[2], ",")) {
      const u = /^UNIQUE\s*\(([^)]*)\)$/i.exec(part);
      if (u) { t.uniques.push(u[1].split(",").map((c) => c.trim())); continue; }
      if (/^(PRIMARY KEY|FOREIGN KEY|CHECK|CONSTRAINT)\b/i.test(part)) continue;
      const [name, ...rest] = part.split(/\s+/), def = rest.join(" ");
      // The rule on a column's values, with its brackets matched.
      let check: string | null = null; const at = def.search(/\bCHECK\s*\(/i);
      if (at >= 0) { let depth = 0, i = def.indexOf("(", at); const start = i; for (; i < def.length; i++) { if (def[i] === "(") depth++; else if (def[i] === ")" && --depth === 0) break; } check = def.slice(start + 1, i); }
      t.columns.push({ name, def, check });
    }
    tables.push(t);
  }
  return { tables, others, creates };
}

/** The same hash the audit trail uses, kept here so a step never depends on application code that may change later. */
const rowHash = (prev: string | null, r: { accountId: number; at: string; actor: string; action: string; conversationId: number | null; detailText: string }): string =>
  createHash("sha256").update([prev ?? "start", r.accountId, r.at, r.actor, r.action, r.conversationId ?? "", r.detailText].join("\u001f")).digest("hex");

async function baseline(db: Raw, notes: string[]): Promise<void> {
  const had = new Set((await db.query<{ table_name: string }>(`SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'`)).rows.map((r) => r.table_name));
  const { tables, others, creates } = tablesIn(SCHEMA_SQL);
  for (const st of creates) await db.exec(st);
  for (const t of tables.filter((x) => had.has(x.name))) {
    const cols = new Set((await db.query<{ column_name: string }>(`SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1`, [t.name])).rows.map((r) => r.column_name));
    const rows = Number((await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${t.name}`)).rows[0].n);
    for (const c of t.columns) {
      if (!cols.has(c.name)) {
        let def = c.def.replace(/\bPRIMARY KEY\b/i, "");
        // A column that must have a value, with no default, cannot be added to rows that already exist.
        if (rows > 0 && /\bNOT NULL\b/i.test(def) && !/\bDEFAULT\b|\bGENERATED\b/i.test(def)) { def = def.replace(/\bNOT NULL\b/i, ""); notes.push(`${t.name}.${c.name} was added without "must have a value", because ${rows} row(s) already existed`); }
        await db.exec(`ALTER TABLE ${t.name} ADD COLUMN ${c.name} ${def}`);
        continue;
      }
      if (c.check) {
        // The rule on this column may have changed since the table was made (a new status, a new channel).
        await db.exec(`ALTER TABLE ${t.name} DROP CONSTRAINT IF EXISTS ${t.name}_${c.name}_check`);
        if (t.name === "conversations" && c.name === "status") await db.exec(`UPDATE conversations SET status = 'waiting_us' WHERE status = 'waiting'`);
        const broken = Number((await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${t.name} WHERE NOT (${c.check})`)).rows[0].n);
        await db.exec(`ALTER TABLE ${t.name} ADD CONSTRAINT ${t.name}_${c.name}_check CHECK (${c.check})${broken ? " NOT VALID" : ""}`);
        if (broken) notes.push(`${broken} old row(s) in ${t.name} have a ${c.name} the rule no longer allows; they were left as they are and new rows must follow the rule`);
      }
    }
    for (const u of t.uniques) {
      const name = `${t.name}_${u.join("_")}_key`;
      if (!(await db.query(`SELECT 1 FROM pg_constraint WHERE conrelid = $1::regclass AND conname = $2`, [t.name, name])).rows.length) await db.exec(`ALTER TABLE ${t.name} ADD CONSTRAINT ${name} UNIQUE (${u.join(", ")})`);
    }
  }
  for (const st of others) await db.exec(st);
  // Audit rows from before the chain existed are sealed now, as they stand, so the check has something to hold them to.
  if (had.has("audit")) {
    const loose = (await db.query<{ account_id: number }>(`SELECT DISTINCT account_id FROM audit WHERE hash IS NULL`)).rows;
    for (const { account_id } of loose) {
      let prev: string | null = null, sealed = 0;
      for (const r of (await db.query(`SELECT id, at, actor, action, conversation_id, detail, hash FROM audit WHERE account_id = $1 ORDER BY id`, [account_id])).rows) {
        if (r.hash) { prev = r.hash; continue; }
        const detailText = JSON.stringify(r.detail ?? {}), hash = rowHash(prev, { accountId: account_id, at: new Date(r.at).toISOString(), actor: r.actor, action: r.action, conversationId: r.conversation_id, detailText });
        await db.query(`UPDATE audit SET detail_text = $2, prev_hash = $3, hash = $4 WHERE id = $1`, [r.id, detailText, prev, hash]);
        prev = hash; sealed++;
      }
      notes.push(`${sealed} audit row(s) of account ${account_id} written before the tamper check existed were sealed as they stood`);
    }
  }
}

/** Step 2: the job queue, and a name of its own for drafts left through the API. */
async function jobsAndApiDrafts(db: Raw, notes: string[]): Promise<void> {
  await db.exec(`
    CREATE TABLE jobs (
      id serial PRIMARY KEY,
      account_id int REFERENCES accounts(id),
      kind text NOT NULL,
      payload jsonb NOT NULL DEFAULT '{}'::jsonb,
      unique_key text UNIQUE,
      run_at timestamptz NOT NULL DEFAULT now(),
      state text NOT NULL DEFAULT 'queued' CHECK (state IN ('queued','running','done','failed')),
      attempts int NOT NULL DEFAULT 0,
      max_attempts int NOT NULL DEFAULT 5,
      locked_by text,
      locked_until timestamptz,
      last_error text,
      result jsonb,
      created_at timestamptz NOT NULL DEFAULT now(),
      finished_at timestamptz
    );
    CREATE INDEX jobs_due ON jobs (run_at) WHERE state IN ('queued','running');
    ALTER TABLE drafts DROP CONSTRAINT IF EXISTS drafts_made_by_check;
    ALTER TABLE drafts ADD CONSTRAINT drafts_made_by_check CHECK (made_by IN ('model','person','system','api'));
  `);
  await apiDraftsData(db, notes);
}
async function apiDraftsData(db: Pick<Raw, "query">, notes: string[]): Promise<void> {
  // Drafts left through the API before this step were stored as 'system', the mark of the satisfaction question,
  // and were treated as one when sent. The audit trail says which they were.
  const fixed = (await db.query(`UPDATE drafts d SET made_by = 'api' WHERE d.made_by = 'system'
    AND EXISTS (SELECT 1 FROM audit a WHERE a.action = 'draft_made' AND a.detail->>'by' = 'api' AND a.detail->>'draftId' = d.id::text) RETURNING d.id`)).rows.length;
  if (fixed) notes.push(`${fixed} draft(s) left through the API were re-marked so they are no longer treated as satisfaction questions`);
}

/** Step 3: the language a customer writes in, and the checked text behind a translated draft. */
async function languageColumns(db: Raw): Promise<void> {
  await db.exec(`
    ALTER TABLE conversations ADD COLUMN language text;
    ALTER TABLE drafts ADD COLUMN checked_text text;
    ALTER TABLE drafts ADD COLUMN translated_to text;
  `);
}

/**
 * Step 4: indexes. The first load test (docs/perf) found the desk's list of conversations taking seconds at two
 * thousand tickets: every row looked through every message to find its own. These let each lookup go straight there.
 */
async function lookupIndexes(db: Raw): Promise<void> {
  const byConversation = ["messages", "drafts", "notes", "attachments", "alerts", "audit", "action_runs", "routing_log", "email_ids", "answer_reviews", "reply_claims"];
  for (const t of byConversation) await db.exec(`CREATE INDEX IF NOT EXISTS ${t}_conversation ON ${t} (conversation_id, id)`);
  await db.exec(`
    CREATE INDEX IF NOT EXISTS conversations_newest ON conversations (account_id, last_message_at DESC, id DESC);
    CREATE INDEX IF NOT EXISTS conversations_customer ON conversations (customer_id);
    CREATE INDEX IF NOT EXISTS drafts_waiting ON drafts (conversation_id) WHERE status = 'waiting';
    CREATE INDEX IF NOT EXISTS drafts_scheduled ON drafts (send_at) WHERE status = 'scheduled';
    CREATE INDEX IF NOT EXISTS audit_account ON audit (account_id, id);
    CREATE INDEX IF NOT EXISTS passages_article ON passages (article_id);
    CREATE INDEX IF NOT EXISTS attachments_draft ON attachments (draft_id);
    CREATE INDEX IF NOT EXISTS attachments_message ON attachments (message_id);
    CREATE INDEX IF NOT EXISTS sessions_user ON sessions (user_id);
  `);
}

/** Step 5: an end date on API keys. */
async function keyExpiry(db: Raw): Promise<void> {
  await db.exec(`ALTER TABLE api_keys ADD COLUMN expires_at timestamptz`);
}

/** Step 6: an account's own list of words that mean the same thing to it, used by search. */
async function synonymsColumn(db: Raw): Promise<void> {
  await db.exec(`ALTER TABLE account_settings ADD COLUMN synonyms jsonb NOT NULL DEFAULT '[]'::jsonb`);
}

/**
 * Step 7, the owner's ruling R4: a new account's website chat waits for a person. Answering by itself is a choice a
 * business makes. An existing account keeps the mode it has: changing how a live desk behaves is its owner's call.
 */
async function chatWaitsByDefault(db: Raw): Promise<void> {
  await db.exec(`ALTER TABLE accounts ALTER COLUMN web_chat_mode SET DEFAULT 'draft'`);
}

/** Tables whose rows are hidden from the app the moment a person is erased. The row rule is in db.ts. */
export const HIDDEN_ON_ERASE = ["customers", "conversations", "messages", "drafts", "notes", "attachments", "conversation_tags", "action_runs", "routing_log", "email_ids", "answer_reviews", "alerts", "reply_claims", "consents", "outbox"] as const;

/**
 * Step 8, the owner's ruling R2: erasing a person first marks and hides them; the rows are purged after a hold the
 * operator can see. This is the written exception to "never wipe rows": a person's right to be erased needs a real purge.
 */
async function eraseWithHold(db: Raw): Promise<void> {
  for (const t of HIDDEN_ON_ERASE) await db.exec(`ALTER TABLE ${t} ADD COLUMN erased_at timestamptz`);
  await db.exec(`
    ALTER TABLE customers ADD COLUMN erased_snapshot jsonb;
    ALTER TABLE conversations ADD COLUMN erased_key text;
    ALTER TABLE account_settings ADD COLUMN erase_hold_days int NOT NULL DEFAULT 30 CHECK (erase_hold_days BETWEEN 1 AND 365);
    CREATE TABLE erasures (
      id serial PRIMARY KEY,
      account_id int NOT NULL REFERENCES accounts(id),
      customer_ids int[] NOT NULL,
      conversation_ids int[] NOT NULL,
      addresses text[] NOT NULL,
      erased_by int NOT NULL REFERENCES users(id),
      erased_at timestamptz NOT NULL DEFAULT now(),
      purge_after timestamptz NOT NULL,
      state text NOT NULL DEFAULT 'hidden' CHECK (state IN ('hidden','restored','purged')),
      settled_at timestamptz
    );
    CREATE INDEX erasures_due ON erasures (purge_after) WHERE state = 'hidden';
  `);
}

/** Step 9: which request made each audit row, and how long each model call took. */
async function traceColumns(db: Raw): Promise<void> {
  await db.exec(`ALTER TABLE audit ADD COLUMN request_id text; ALTER TABLE model_calls ADD COLUMN duration_ms int;`);
}

/** Step 10: which earlier open question a knowledge gap repeats, as the model judged it. Its own id when it repeats none. */
async function gapGroups(db: Raw): Promise<void> {
  await db.exec(`ALTER TABLE answer_reviews ADD COLUMN gap_group int`);
}

/** Step 11: when an erased person asked to be contacted again. The mark is kept and closed, never deleted. */
async function liftedMarks(db: Raw): Promise<void> {
  await db.exec(`ALTER TABLE suppressions ADD COLUMN lifted_at timestamptz`);
}

/** Step 12: alerts about the resolve target, kept apart from those about the first reply. */
async function resolveAlerts(db: Raw): Promise<void> {
  await db.exec(`ALTER TABLE conversations ADD COLUMN warned_resolve boolean NOT NULL DEFAULT false, ADD COLUMN missed_resolve boolean NOT NULL DEFAULT false;`);
  await resolveAlertsData(db);
}
/** A ticket that already had an alert counts as alerted for both targets, so an upgrade does not raise a pile of old ones. */
async function resolveAlertsData(db: Pick<Raw, "query">): Promise<void> {
  await db.query(`UPDATE conversations SET warned_resolve = warned_for IS NOT NULL, missed_resolve = missed_for IS NOT NULL WHERE warned_for IS NOT NULL OR missed_for IS NOT NULL`);
}

export const MIGRATIONS: Migration[] = [
  { version: 1, name: "the schema as of October 2027, and the upgrade of any earlier database to it", up: baseline },
  { version: 2, name: "a job queue; drafts left through the API get their own mark", up: jobsAndApiDrafts, data: apiDraftsData },
  { version: 3, name: "the customer's language on a conversation; the checked text behind a translated draft", up: languageColumns },
  { version: 4, name: "indexes for looking things up by conversation, found wanting by the first load test", up: lookupIndexes },
  { version: 5, name: "an end date on API keys", up: keyExpiry },
  { version: 6, name: "an account's own word list for search", up: synonymsColumn },
  { version: 7, name: "website chat waits for a person unless the business turns answers on", up: chatWaitsByDefault },
  { version: 8, name: "erasing a person hides them first and purges after a set hold", up: eraseWithHold },
  { version: 9, name: "the request behind each audit row, and the time each model call took", up: traceColumns },
  { version: 10, name: "which earlier question a knowledge gap repeats", up: gapGroups },
  { version: 11, name: "an erased person who asks to be contacted again can be", up: liftedMarks },
  { version: 12, name: "alerts about the resolve target, apart from those about the first reply", up: resolveAlerts, data: resolveAlertsData },
];
export const LATEST = MIGRATIONS[MIGRATIONS.length - 1].version;

export type MigrateResult = { from: number; to: number; ran: string[]; notes: string[] };
/**
 * Bring the database to the latest step. `inTransaction` runs its function inside one transaction with full rights.
 * A database that has had a step this code does not know was made by a newer copy of Inbox: it is refused, untouched.
 */
export async function migrate(inTransaction: <T>(fn: (db: Raw) => Promise<T>) => Promise<T>, migrations: Migration[] = MIGRATIONS): Promise<MigrateResult> {
  const latest = migrations[migrations.length - 1].version;
  const from = await inTransaction(async (db) => {
    await db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (version int PRIMARY KEY, name text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())`);
    return Number((await db.query<{ v: number | null }>(`SELECT max(version) AS v FROM schema_migrations`)).rows[0].v ?? 0);
  });
  if (from > latest) throw new Error(`This database was last opened by a newer copy of Inbox (step ${from}). This copy knows up to step ${latest}. Upgrade the code. Nothing was changed.`);
  const ran: string[] = [], notes: string[] = [];
  for (const m of migrations.filter((x) => x.version > from)) {
    await inTransaction(async (db) => {
      await m.up(db, notes);
      await db.query(`INSERT INTO schema_migrations (version, name) VALUES ($1,$2)`, [m.version, m.name]);
    });
    ran.push(`${m.version}: ${m.name}`);
  }
  return { from, to: latest, ran, notes };
}
