import { afterAll, beforeAll, describe, expect, it } from "vitest";
import crypto from "node:crypto";
import { createReadStream, mkdtempSync, rmSync, statSync, writeFileSync, readFileSync } from "node:fs";
import { gunzipSync, gzipSync } from "node:zlib";
import { tmpdir } from "node:os";
import path from "node:path";
import { boot, dropTestDb, type Booted } from "./helper";

let t: Booted;
const dir = mkdtempSync(path.join(tmpdir(), "inbox-backup-"));
const file = path.join(dir, "inbox.jsonl.gz");
const onServer = !!process.env.INBOX_TEST_DATABASE_URL;
const made: string[] = [];
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

/** Everything in the database, as the database itself writes it, in UTC: to compare before and after. */
async function picture(): Promise<Record<string, string[]>> {
  const { sys } = await import("../src/server/db");
  const { tablesInOrder } = await import("../src/server/backup");
  return sys(async (q) => {
    await q.query(`SET LOCAL TIME ZONE 'UTC'`);
    const out: Record<string, string[]> = {};
    for (const tb of await tablesInOrder(q)) out[tb.name] = (await q.query<{ r: string }>(`SELECT row_to_json(x)::text AS r FROM (SELECT ${tb.columns.map((c) => `"${c}"`).join(", ")} FROM ${tb.name} ORDER BY ${(tb.key.length ? tb.key : tb.columns).map((c) => `"${c}"`).join(", ")}) x`)).rows.map((r) => r.r);
    return out;
  });
}
/** Close the database in use and open a new, empty one of the kind asked for. */
async function emptyDatabase(kind: "built-in" | "server"): Promise<void> {
  const { closeDb, openDb, databaseKind } = await import("../src/server/db");
  await closeDb();
  if (kind === "server") {
    const pg = (await import("pg")).default, admin = new URL(process.env.INBOX_TEST_DATABASE_URL!), name = `inbox_r_${crypto.randomBytes(6).toString("hex")}`;
    const c = new pg.Client({ connectionString: admin.href }); await c.connect(); await c.query(`CREATE DATABASE ${name}`); await c.end();
    made.push(name); admin.pathname = `/${name}`; process.env.DATABASE_URL = admin.href;
    await openDb("");
  } else { delete process.env.DATABASE_URL; await openDb(""); }
  expect(databaseKind()).toBe(kind);
}

beforeAll(async () => {
  t = await boot();
  // Make the data less tidy than the demo: a file, a merged customer (a row that points at another row of its own
  // table), an imported desk, a note, an API key, a person who opted out.
  await t.mailIn({ from: "Pia Holt <pia.holt@example.com>", subject: "Photo", text: "Here is the photo.", attachments: [{ filename: "wheel.png", mime: "image/png", content: PNG.toString("base64") }] });
  await t.textIn({ From: "+12025550191", Body: "Hi, this is Pia, do you ship parts?" });
  const ids = async (w: string) => (await t.rowsA<{ id: number }>(`SELECT id FROM customers WHERE ${w}`))[0].id;
  expect((await t.call(t.cookieA, `/api/desk/customers/${await ids("phone = '+12025550191'")}/merge`, { into: await ids("email = 'pia.holt@example.com'") })).body.ok).toBe(true);
  await t.call(t.cookieA, "/api/desk/import", { source: "zendesk", content: readFileSync("examples/import/zendesk.json", "utf8") });
  const conv = (await t.rowsA<{ id: number }>(`SELECT id FROM conversations ORDER BY id LIMIT 1`))[0].id;
  await t.call(t.cookieA, `/api/desk/conversations/${conv}/notes`, { body: "A note that must survive." });
  await t.call(t.cookieA, "/api/desk/api-keys", { name: "Survives a restore", scopes: ["read"] });
  await t.textIn({ From: "+12025550192", Body: "STOP" });
  await t.call(t.cookieA, "/api/desk/mailboxes", { address: "help@harborbikes.example", imapHost: "imap.harborbikes.example", smtpHost: "smtp.harborbikes.example", password: "made-up-mailbox-password" });
});
afterAll(async () => {
  await t.stop().catch(() => undefined);
  if (onServer) { const { closeDb } = await import("../src/server/db"); await closeDb(); const pg = (await import("pg")).default; const c = new pg.Client({ connectionString: process.env.INBOX_TEST_DATABASE_URL }); await c.connect(); for (const n of made) await dropTestDb((s) => c.query(s), n); await c.end(); }
  rmSync(dir, { recursive: true, force: true });
});

describe("backup and restore (task 176)", () => {
  let before: Record<string, string[]>, summary: any;
  it("writes one compressed file only its owner can read, with every row of every table", async () => {
    const { backupTo } = await import("../src/server/backup");
    before = await picture();
    summary = await backupTo(file);
    expect(statSync(file).mode & 0o077).toBe(0);
    const lines = gunzipSync(readFileSync(file)).toString("utf8").trim().split("\n").map((l) => JSON.parse(l));
    expect(lines[0]).toMatchObject({ inbox_backup: 1, step: (await import("../src/server/migrations")).LATEST });
    expect(lines.at(-1)).toEqual({ end: true, rows: summary.rows });
    expect(summary.rows).toBe(Object.values(before).reduce((n, rows) => n + rows.length, 0));
    expect(summary.rows).toBeGreaterThan(150);
    expect(Object.keys(summary.tables)).toEqual(lines[0].tables);
    // Parents before children, so a restore never meets a row whose parent is not there yet.
    const order = lines[0].tables as string[];
    for (const [child, parent] of [["users", "accounts"], ["conversations", "customers"], ["messages", "conversations"], ["drafts", "conversations"], ["attachments", "messages"], ["notes", "users"]]) expect(order.indexOf(parent), `${parent} before ${child}`).toBeLessThan(order.indexOf(child));
    for (const skipped of ["sessions", "jobs", "sso_states", "schema_migrations"]) expect(order).not.toContain(skipped);
    expect(summary.tables.attachments).toBeGreaterThanOrEqual(1);
  });

  it("restores into an empty database exactly: every table, row for row, as the database itself writes them", async () => {
    const { restoreFrom } = await import("../src/server/backup");
    await emptyDatabase(onServer ? "server" : "built-in");
    expect(Object.values(await picture()).flat().length).toBe(0);
    const out = await restoreFrom(file);
    expect(out.rows).toBe(summary.rows);
    const after = await picture();
    for (const table of Object.keys(before)) expect(after[table], table).toEqual(before[table]);
    expect(Object.keys(after)).toEqual(Object.keys(before));
  });

  it("the restored desk works: sign-in, the wall, the audit check, stored keys, files, merges, and numbering that carries on", async () => {
    // Who was signed in is not in a backup: the old session is gone, and the same password signs in again.
    expect((await t.call(t.cookieA, "/api/me")).status).toBe(401);
    (await import("../src/server/api")).loginLimiter.reset();
    const res = await fetch(`${t.base}/api/login`, { method: "POST", headers: { "content-type": "application/json", "x-inbox": "1" }, body: JSON.stringify(t.DEMO.a.user) });
    const cookie = (res.headers.get("set-cookie") ?? "").split(";")[0];
    expect(res.status).toBe(200);
    expect((await t.call(cookie, "/api/desk/audit/verify")).body.ok).toBe(true);
    expect((await t.rowsB(`SELECT 1 FROM conversations WHERE account_id <> $1`, [t.accountB])).length).toBe(0);
    expect((await t.rowsA(`SELECT 1 FROM conversations`)).length).toBeGreaterThan(5);
    const { decrypt } = await import("../src/server/secrets");
    expect(decrypt((await t.rowsA<{ password_enc: string }>(`SELECT password_enc FROM mailboxes`))[0].password_enc)).toBe("made-up-mailbox-password");
    const pic = (await t.rowsA<{ content: Uint8Array }>(`SELECT content FROM attachments WHERE filename = 'wheel.png'`))[0].content;
    expect(Buffer.from(pic).equals(PNG)).toBe(true);
    expect((await t.rowsA<{ merged_into: number }>(`SELECT merged_into FROM customers WHERE phone = '+12025550191'`))[0].merged_into).toBe((await t.rowsA<{ id: number }>(`SELECT id FROM customers WHERE email = 'pia.holt@example.com'`))[0].id);
    const { optedOut } = await import("../src/server/optOuts");
    expect((await optedOut(t.accountA)).hasLine("+12025550192")).toBe(true);
    // A new message after the restore gets new numbers, above the restored ones, and the desk carries on.
    const top = (await t.rowsA<{ m: number }>(`SELECT max(id) AS m FROM messages`))[0].m;
    await t.mailIn({ from: "after.restore@example.com", subject: "New", text: "How long is the warranty on a frame?" });
    const fresh = (await t.rowsA<{ id: number }>(`SELECT id FROM messages WHERE id > $1`, [top]));
    expect(fresh.length).toBe(1);
    expect((await t.call(cookie, "/api/desk/audit/verify")).body.ok).toBe(true);
  });

  it("refuses to restore over a database that has accounts, a file that is not a backup, one cut short, and one from a newer copy; each time nothing changes", async () => {
    const { restoreFrom } = await import("../src/server/backup");
    const count = async () => Object.values(await picture()).flat().length;
    const had = await count();
    await expect(restoreFrom(file)).rejects.toThrow(/already has accounts in it.*Nothing was changed/);
    expect(await count()).toBe(had);
    await emptyDatabase(onServer ? "server" : "built-in");
    const lines = gunzipSync(readFileSync(file)).toString("utf8").trim().split("\n");
    const write = (name: string, content: string[]) => { const p = path.join(dir, name); writeFileSync(p, gzipSync(content.join("\n") + "\n")); return p; };
    await expect(restoreFrom(write("not.gz", ['{"hello":"world"}']))).rejects.toThrow(/not an Inbox backup/);
    await expect(restoreFrom(write("short.gz", lines.slice(0, Math.floor(lines.length / 2))))).rejects.toThrow(/stops before its end/);
    await expect(restoreFrom(write("lost-rows.gz", [...lines.slice(0, 40), lines.at(-1)!]))).rejects.toThrow(/damaged/);
    const future = JSON.parse(lines[0]); future.step = 999;
    await expect(restoreFrom(write("future.gz", [JSON.stringify(future), ...lines.slice(1)]))).rejects.toThrow(/newer copy of Inbox \(step 999\)/);
    writeFileSync(path.join(dir, "plain.txt"), "not compressed at all");
    await expect(restoreFrom(path.join(dir, "plain.txt"))).rejects.toThrow();
    expect(await count()).toBe(0);
    expect(createReadStream).toBeTypeOf("function");
  });

  it("a backup made before a later step is brought up to date as an upgrade would: old alerts are not raised again", async () => {
    const { restoreFrom } = await import("../src/server/backup");
    const { sys } = await import("../src/server/db");
    const lines = gunzipSync(readFileSync(file)).toString("utf8").trim().split("\n").map((l) => JSON.parse(l));
    lines[0].step = 11;
    for (const l of lines) if (l.t === "conversations") { delete l.r.warned_resolve; delete l.r.missed_resolve; }
    const old = path.join(dir, "step11.gz");
    writeFileSync(old, gzipSync(lines.map((l) => JSON.stringify(l)).join("\n") + "\n"));
    await restoreFrom(old);
    const rows = (await sys((q) => q.query<any>(`SELECT warned_for, missed_for, warned_resolve, missed_resolve FROM conversations`))).rows;
    expect(rows.some((r) => r.missed_for != null)).toBe(true);
    for (const r of rows) expect([r.warned_resolve, r.missed_resolve]).toEqual([r.warned_for != null, r.missed_for != null]);
  });

  it("the two commands work end to end on a data folder: make an account, back it up, restore it into a new folder, and refuse a second restore", async () => {
    const { execFile } = await import("node:child_process");
    const env = { PATH: process.env.PATH ?? "", INBOX_SECRET: "made-up-secret-for-test" };
    const go = (script: string, args: string[], extra: Record<string, string>) => new Promise<{ code: number; out: string }>((resolve) => execFile(path.resolve("node_modules/.bin/tsx"), [`scripts/${script}.mts`, ...args], { env: { ...env, ...extra }, timeout: 90_000 }, (err, stdout, stderr) => resolve({ code: err ? 1 : 0, out: stdout + stderr })));
    const from = path.join(dir, "data-a"), to = path.join(dir, "data-b"), out = path.join(dir, "cli", "backup.jsonl.gz");
    expect((await go("new-account", ["Birch Lane Vets", "owner@birchlane.example", "Sam"], { INBOX_DATA_DIR: from })).code).toBe(0);
    const backed = await go("backup", [out], { INBOX_DATA_DIR: from });
    expect(backed.code, backed.out).toBe(0);
    expect(backed.out).toMatch(/Backed up \d+ rows from \d+ tables \(database step \d+\)/);
    expect(backed.out).toMatch(/in the clear/);
    const restored = await go("restore", [out], { INBOX_DATA_DIR: to });
    expect(restored.code, restored.out).toBe(0);
    expect(restored.out).toMatch(/Restored \d+ rows/);
    const again = await go("restore", [out], { INBOX_DATA_DIR: to });
    expect(again.code).toBe(1);
    expect(again.out).toMatch(/Not restored: This database already has accounts in it/);
    // The account is there in the new folder: making it again is refused because the owner's email is taken.
    expect((await go("new-account", ["Birch Lane Vets", "owner@birchlane.example", "Sam"], { INBOX_DATA_DIR: to })).out).toMatch(/already signs in/);
    expect((await go("backup", [], { INBOX_DATA_DIR: from })).out).toMatch(/Usage:/);
    expect((await go("restore", [out], {})).out).toMatch(/Set INBOX_DATA_DIR/);
  }, 300_000);

  // Only when the tests are pointed at a Postgres server: the same file moves a desk between the two kinds of database.
  it.runIf(onServer)("moves a desk from a Postgres server to the built-in database and back, row for row", async () => {
    const { restoreFrom, backupTo } = await import("../src/server/backup");
    await emptyDatabase("built-in");
    await restoreFrom(file);
    const inBuiltIn = await picture();
    for (const table of Object.keys(before)) expect(inBuiltIn[table], `server to built-in: ${table}`).toEqual(before[table]);
    const second = path.join(dir, "from-built-in.jsonl.gz");
    await backupTo(second);
    await emptyDatabase("server");
    await restoreFrom(second);
    const backOnServer = await picture();
    for (const table of Object.keys(before)) expect(backOnServer[table], `built-in to server: ${table}`).toEqual(before[table]);
  });
});
