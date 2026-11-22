import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { boot, type Booted } from "./helper";

let t: Booted;
beforeAll(async () => { t = await boot(); });
afterAll(async () => { await t.stop(); });

describe("the wall between accounts", () => {
  it("is on with nothing set: each account reads only its own rows, in every walled table", async () => {
    const { WALLED_TABLES } = await import("../src/server/schema");
    const { sys } = await import("../src/server/db");
    for (const table of WALLED_TABLES) {
      const all = (await sys((q) => q.query<{ account_id: number }>(`SELECT account_id FROM ${table}`))).rows;
      const a = await t.rowsA<{ account_id: number }>(`SELECT account_id FROM ${table}`);
      const b = await t.rowsB<{ account_id: number }>(`SELECT account_id FROM ${table}`);
      expect(a.every((r) => r.account_id === t.accountA), `${table}: account A saw a row that is not its own`).toBe(true);
      expect(b.every((r) => r.account_id === t.accountB), `${table}: account B saw a row that is not its own`).toBe(true);
      expect(a.length + b.length, `${table}: rows outside both accounts`).toBe(all.length);
    }
    // The test is only worth something if there are rows on both sides to hide.
    expect((await t.rowsA(`SELECT 1 FROM conversations`)).length).toBeGreaterThan(0);
    expect((await t.rowsB(`SELECT 1 FROM conversations`)).length).toBeGreaterThan(0);
  });

  it("shows nothing when no account is named", async () => {
    const { asAppWithNoAccount } = await import("../src/server/db");
    const { WALLED_TABLES } = await import("../src/server/schema");
    for (const table of WALLED_TABLES) expect((await asAppWithNoAccount((q) => q.query(`SELECT 1 FROM ${table}`))).rows.length, table).toBe(0);
  });

  it("refuses a write into another account, and an update or delete of another account's rows touches nothing", async () => {
    const { withAccount } = await import("../src/server/db");
    await expect(withAccount(t.accountA, (q) => q.query(`INSERT INTO articles (account_id, title, body) VALUES ($1,'x','y')`, [t.accountB]))).rejects.toThrow(/row-level security/);
    const bConv = (await t.rowsB<{ id: number }>(`SELECT id FROM conversations LIMIT 1`))[0].id;
    expect((await t.rowsA(`UPDATE conversations SET status = 'closed' WHERE id = $1 RETURNING id`, [bConv])).length).toBe(0);
    expect((await t.rowsA(`DELETE FROM messages WHERE conversation_id = $1 RETURNING id`, [bConv])).length).toBe(0);
    expect((await t.rowsB(`SELECT 1 FROM messages WHERE conversation_id = $1`, [bConv])).length).toBeGreaterThan(0);
  });

  it("gives the app role no way to read sign-in tables or to switch the rules off", async () => {
    const { withAccount } = await import("../src/server/db");
    for (const table of ["users", "sessions", "accounts", "channel_lines", "sso_configs", "sso_states", "jobs"]) await expect(withAccount(t.accountA, (q) => q.query(`SELECT * FROM ${table}`))).rejects.toThrow(/permission denied/);
    await expect(withAccount(t.accountA, (q) => q.query(`ALTER TABLE messages DISABLE ROW LEVEL SECURITY`))).rejects.toThrow();
    await expect(withAccount(t.accountA, (q) => q.query(`SET LOCAL row_security = off; SELECT * FROM messages`))).rejects.toThrow();
  });

  it("covers every table that holds account data: a new table left outside the wall fails here", async () => {
    const { sys } = await import("../src/server/db");
    const { WALLED_TABLES } = await import("../src/server/schema");
    const withAccountId = (await sys((q) => q.query<{ table_name: string }>(`SELECT table_name FROM information_schema.columns WHERE table_schema = 'public' AND column_name = 'account_id'`))).rows.map((r) => r.table_name);
    const outside = withAccountId.filter((n) => !(WALLED_TABLES as readonly string[]).includes(n)).sort();
    // users and sessions name an account but are read only before an account is known; the app role has no access to them at all.
    // channel_lines says which account owns a line on a channel; it too is read only before an account is known.
    expect(outside).toEqual(["channel_lines", "jobs", "sessions", "sso_configs", "sso_states", "users"]);
    const forced = (await sys((q) => q.query<{ relname: string }>(`SELECT relname FROM pg_class WHERE relrowsecurity AND relforcerowsecurity`))).rows.map((r) => r.relname);
    for (const table of WALLED_TABLES) expect(forced, table).toContain(table);
  });

  it("catches a new table that was added without row rules (task 152)", async () => {
    const { sys } = await import("../src/server/db");
    const { WALLED_TABLES } = await import("../src/server/schema");
    const check = async () => {
      const named = (await sys((q) => q.query<{ table_name: string }>(`SELECT table_name FROM information_schema.columns WHERE table_schema = 'public' AND column_name = 'account_id'`))).rows.map((r) => r.table_name);
      const forced = (await sys((q) => q.query<{ relname: string }>(`SELECT relname FROM pg_class WHERE relrowsecurity AND relforcerowsecurity`))).rows.map((r) => r.relname);
      const open = ["channel_lines", "jobs", "sessions", "sso_configs", "sso_states", "users"];
      return { notListed: named.filter((n) => !(WALLED_TABLES as readonly string[]).includes(n) && !open.includes(n)), listedButOpen: WALLED_TABLES.filter((n) => !forced.includes(n)) };
    };
    expect(await check()).toEqual({ notListed: [], listedButOpen: [] });
    // Someone adds a table that holds account data and forgets the rules: the same check now names it.
    await sys((q) => q.query(`CREATE TABLE forgotten_notes (id serial PRIMARY KEY, account_id int NOT NULL, body text)`));
    try { expect((await check()).notListed).toEqual(["forgotten_notes"]); }
    finally { await sys((q) => q.query(`DROP TABLE forgotten_notes`)); }
    // And a table on the list whose rules were switched off is named too.
    await sys((q) => q.query(`ALTER TABLE suppressions NO FORCE ROW LEVEL SECURITY`));
    try { expect((await check()).listedButOpen).toEqual(["suppressions"]); }
    finally { await sys((q) => q.query(`ALTER TABLE suppressions FORCE ROW LEVEL SECURITY`)); }
  });

  it("holds at the staff API: a person in account A cannot open, reply to or approve anything of account B", async () => {
    const bConv = (await t.rowsB<{ id: number }>(`SELECT id FROM conversations LIMIT 1`))[0].id;
    const bDraft = (await t.rowsB<{ id: number }>(`SELECT id FROM drafts WHERE status = 'waiting' LIMIT 1`))[0].id;
    expect((await t.call(t.cookieA, `/api/desk/conversations/${bConv}`)).status).toBe(404);
    expect((await t.call(t.cookieA, `/api/desk/conversations/${bConv}/reply`, { body: "hello" })).body.sent).toBe(false);
    expect((await t.call(t.cookieA, `/api/desk/drafts/${bDraft}/send`, {})).body.sent).toBe(false);
    expect((await t.call(t.cookieA, `/api/desk/drafts/${bDraft}/discard`, {})).body.ok).toBe(false);
    expect((await t.rowsB(`SELECT 1 FROM drafts WHERE id = $1 AND status = 'waiting'`, [bDraft])).length).toBe(1);
    const listA = (await t.call(t.cookieA, `/api/desk/conversations`)).body.conversations as Array<{ id: number }>;
    expect(listA.some((c) => c.id === bConv)).toBe(false);
    expect((await t.rowsB(`SELECT 1 FROM outbox`)).length).toBe(0);
  });

  it("keeps the rule-bypassing lookups to a short list of files", () => {
    // tickets.ts: only teamOf, which lists the people of the one account it is given.
    // rules.ts: reads and writes the settings row of the one account it is given.
    // targets.ts: only the list of account ids, for the once-a-minute pass.
    // background.ts: only the list of accounts, for the timers.
    // people.ts and sso.ts: the sign-in tables, always with the account named in the query.
    // backup.ts: reads or fills every table, for a backup or a restore run by whoever runs the server. No web address reaches it.
    // privacy.ts: erase, purge and undo work on rows the app role can no longer see, always with the account named.
    // jobs.ts: the queue of background work, which every account's jobs share. The app role cannot read that table.
    // health.ts: "is the database there" and a few whole-install counts for monitoring. Numbers only, never a row.
    const allowed = ["api.ts", "auth.ts", "background.ts", "backup.ts", "health.ts", "inbound.ts", "jobs.ts", "people.ts", "privacy.ts", "rules.ts", "seed.ts", "sso.ts", "targets.ts", "tickets.ts"];
    const users = readdirSync("src/server").filter((f) => /\bsys\(/.test(readFileSync(`src/server/${f}`, "utf8"))).sort();
    expect(users).toEqual(allowed);
  });
});
