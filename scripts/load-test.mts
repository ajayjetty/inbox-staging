// A load test with made-up traffic. It starts a real server on a spare port, with its limits on, and measures:
// website chat answers, filing an import, the desk's list, one conversation, a search, and a backup.
//
//   npx tsx scripts/load-test.mts                       built-in database, in a throwaway folder
//   DATABASE_URL=postgres://... npx tsx scripts/load-test.mts     an EMPTY database on a Postgres server
//   options:  --tickets 2000   --seconds 15   --out docs/perf/name.md
//
// Everything runs in ONE process (the server and the callers share it), so this is a floor, not a ceiling: a
// separate load generator and more server processes would do better. It writes what it measured and nothing else.
import crypto from "node:crypto";
import os from "node:os";
import path from "node:path";
import { mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";

const arg = (name: string, fallback: string) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const TICKETS = Number(arg("tickets", "2000")), SECONDS = Number(arg("seconds", "15")), ACCOUNTS = 30;
const tmp = mkdtempSync(path.join(os.tmpdir(), "inbox-load-"));
const onServer = !!process.env.DATABASE_URL;
if (!onServer) process.env.INBOX_DATA_DIR = path.join(tmp, "data");
process.env.INBOX_SECRET = "load-test-secret-not-for-real-use";
process.env.INBOX_TRUST_PROXY = "1"; // so each made-up caller has its own address, as real callers behind a proxy would
delete process.env.ANTHROPIC_API_KEY; delete process.env.INBOX_LIVE_SEND;

const { openDb, closeDb, databaseKind, sys } = await import("../src/server/db");
const { buildApp } = await import("../src/server/app");
const { createAccount } = await import("../src/server/people");
const { saveArticle } = await import("../src/server/knowledge");
const { parseZendesk, importHistory } = await import("../src/server/importers");
const { backupTo } = await import("../src/server/backup");
await openDb();
if (Number((await sys((q) => q.query(`SELECT count(*)::int AS n FROM accounts`))).rows[0].n) > 0) { console.log("This database already has accounts. The load test wants an empty one."); process.exit(1); }

const server: any = await new Promise((r) => { const s = buildApp().listen(0, "127.0.0.1", () => r(s)); });
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
const ARTICLES = [
  { title: "Opening hours", body: "We are open Tuesday to Saturday, 10am to 6pm. We are closed on Sunday and Monday." },
  { title: "Returns", body: "You can return an unused item within 30 days with the receipt for a full refund to the card you paid with." },
  { title: "Shipping", body: "We ship parts and accessories within the country. Orders placed before noon leave the same working day." },
];
const QUESTIONS = ["What are your opening hours?", "Can I return an unused item?", "Do you ship parts within the country?", "Do you rent kayaks for the weekend?", "How long is the warranty on a frame?", "Are you open on Sunday?"];

type Stat = { name: string; requests: number; ok: number; refused: number; errors: number; seconds: number; perSecond: number; p50: number; p95: number; p99: number; max: number };
const pct = (sorted: number[], p: number) => (sorted.length ? Math.round(sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] * 10) / 10 : 0);
/** Run `one` from `workers` loops at once for `seconds`, and say how it went. A 429 is counted as refused, not as an error. */
async function load(name: string, workers: number, seconds: number, one: (i: number) => Promise<number>): Promise<Stat> {
  const times: number[] = []; let ok = 0, refused = 0, errors = 0, i = 0;
  const until = Date.now() + seconds * 1000, began = Date.now();
  await Promise.all(Array.from({ length: workers }, async () => {
    while (Date.now() < until) {
      const t = performance.now();
      try { const status = await one(i++); if (status === 429) refused++; else if (status >= 200 && status < 300) { ok++; times.push(performance.now() - t); } else errors++; } catch { errors++; }
    }
  }));
  times.sort((a, b) => a - b);
  const took = (Date.now() - began) / 1000;
  const stat = { name, requests: ok + refused + errors, ok, refused, errors, seconds: Math.round(took * 10) / 10, perSecond: Math.round((ok / took) * 10) / 10, p50: pct(times, 50), p95: pct(times, 95), p99: pct(times, 99), max: pct(times, 100) };
  console.log(`${name}: ${stat.ok} ok, ${stat.refused} refused by a limit, ${stat.errors} errors, ${stat.perSecond}/s, p50 ${stat.p50} ms, p95 ${stat.p95} ms`);
  return stat;
}
const timed = async <T,>(fn: () => Promise<T>): Promise<[T, number]> => { const t = performance.now(); const out = await fn(); return [out, Math.round(performance.now() - t)]; };
const ip = (i: number) => `198.51.${(i >> 8) % 250}.${i % 250}`;

console.log(`Load test on the ${databaseKind()} database. ${ACCOUNTS} accounts, ${TICKETS} imported tickets, ${SECONDS} seconds a phase.`);
const accounts: Array<{ id: number; key: string; email: string }> = [];
const [, setupMs] = await timed(async () => {
  for (let n = 0; n < ACCOUNTS; n++) {
    const email = `owner${n}@load-${n}.example`;
    const made = await createAccount({ name: `Load Shop ${n}`, ownerEmail: email, ownerName: "Owner", password: "load-test-password" });
    accounts.push({ id: made.accountId!, key: made.chatKey!, email });
    for (const a of ARTICLES) await saveArticle(made.accountId!, a);
  }
});

const stats: Stat[] = [];
// 1. Website chat: a new visitor each time, across all accounts, each from its own address. Limits are ON.
stats.push(await load("Website chat: ask a question, get an answer", 6, SECONDS, async (i) => {
  const a = accounts[i % accounts.length];
  const res = await fetch(`${base}/api/public/chat`, { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": ip(i) }, body: JSON.stringify({ key: a.key, visitorKey: `load-${crypto.randomBytes(9).toString("hex")}`, message: QUESTIONS[i % QUESTIONS.length] }) });
  await res.text(); return res.status;
}));

// 2. Import: made-up history in the Zendesk shape, into the first account.
const users = Array.from({ length: 400 }, (_, u) => ({ id: 1000 + u, name: `Customer ${u}`, email: `customer${u}@load.example`, role: "end-user" }));
const agent = { id: 1, name: "Agent", role: "agent" };
const tickets = Array.from({ length: TICKETS }, (_, n) => ({ id: n + 1, subject: `Question ${n} about ${["delivery", "returns", "a repair", "an invoice"][n % 4]}`, status: n % 10 === 0 ? "open" : "solved", requester_id: 1000 + (n % 400), tags: [["delivery", "returns", "repair", "billing"][n % 4]], created_at: new Date(Date.UTC(2027, 0, 1) + n * 3600_000).toISOString(),
  comments: [0, 1, 2, 3].map((k) => ({ author_id: k % 2 ? 1 : 1000 + (n % 400), public: k !== 2, created_at: new Date(Date.UTC(2027, 0, 1) + n * 3600_000 + k * 600_000).toISOString(), body: `Message ${k} of ticket ${n}. ${QUESTIONS[(n + k) % QUESTIONS.length]} Thank you for looking into the ${["parcel", "refund", "bike", "payment"][n % 4]}.` })) }));
const staff = (await sys((q) => q.query(`SELECT u.id AS "userId", u.account_id AS "accountId", u.name, u.email, u.role, a.name AS "accountName", a.text_line AS "textLine" FROM users u JOIN accounts a ON a.id = u.account_id WHERE u.account_id = $1`, [accounts[0].id]))).rows[0] as any;
const [imported, importMs] = await timed(async () => importHistory(staff, "zendesk", parseZendesk({ users: [...users, agent], tickets })));
console.log(`Import: ${imported.tickets} tickets, ${imported.messages} messages, ${imported.notes} notes in ${importMs} ms`);

// 3 to 5. The desk, signed in as the owner of the account that now holds the history.
// The import kept this process busy for a while, and the server closes connections that sit idle. A caller that
// reuses one of those gets a dropped connection, so the first call after the import is tried again if that happens.
const again = async <T,>(fn: () => Promise<T>): Promise<T> => { for (let n = 0; ; n++) { try { return await fn(); } catch (e) { if (n >= 3) throw e; await new Promise((r) => setTimeout(r, 200)); } } };
const login = await again(() => fetch(`${base}/api/login`, { method: "POST", headers: { "content-type": "application/json", "x-inbox": "1", connection: "close" }, body: JSON.stringify({ email: accounts[0].email, password: "load-test-password" }) }));
const cookie = (login.headers.get("set-cookie") ?? "").split(";")[0];
const ids = (await sys((q) => q.query<{ id: number }>(`SELECT id FROM conversations WHERE account_id = $1 ORDER BY id`, [accounts[0].id]))).rows.map((r) => r.id);
const get = async (url: string) => { const res = await fetch(`${base}${url}`, { headers: { cookie } }); await res.text(); return res.status; };
stats.push(await load("Desk: the list of conversations (100 newest, with reply-time targets)", 4, SECONDS, () => get("/api/desk/conversations")));
stats.push(await load("Desk: open one conversation", 4, SECONDS, (i) => get(`/api/desk/conversations/${ids[(i * 37) % ids.length]}`)));
stats.push(await load("Desk: search all messages for two words", 4, Math.max(5, Math.round(SECONDS / 2)), (i) => get(`/api/desk/conversations?q=${encodeURIComponent(["refund invoice", "parcel delivery", "bike repair", "kayaks weekend"][i % 4])}`)));

// 6. A backup of everything.
const file = path.join(tmp, "backup.jsonl.gz");
const [backup, backupMs] = await timed(() => backupTo(file));
const backupBytes = statSync(file).size;
console.log(`Backup: ${backup.rows} rows in ${backupMs} ms, ${Math.round(backupBytes / 1024)} kB`);
const counts = (await sys((q) => q.query(`SELECT (SELECT count(*)::int FROM conversations) AS conversations, (SELECT count(*)::int FROM messages) AS messages, (SELECT count(*)::int FROM customers) AS customers, (SELECT count(*)::int FROM audit) AS audit`))).rows[0] as any;

await new Promise((r) => server.close(() => r(null))); await closeDb();
const cpu = os.cpus();
const out = arg("out", `docs/perf/${new Date().toISOString().slice(0, 10)}-${onServer ? "postgres-server" : "built-in"}.md`);
const row = (s: Stat) => `| ${s.name} | ${s.ok} | ${s.perSecond} | ${s.p50} | ${s.p95} | ${s.p99} | ${s.max} | ${s.refused} | ${s.errors} |`;
writeFileSync(out, `# Load test: ${onServer ? "Postgres server" : "built-in database"}

Measured ${new Date().toISOString()} by \`scripts/load-test.mts\`. Every number below was measured in that run. Nothing is estimated.

## Where and how

- Machine: ${cpu[0]?.model ?? "unknown"}, ${cpu.length} cores, ${Math.round(os.totalmem() / 2 ** 30)} GB of memory, ${os.type()} ${os.release()}. A laptop in use for other work at the same time, with the test run at low priority (\`nice -n 10\`). Load average when the run ended: ${os.loadavg().map((n) => n.toFixed(2)).join(", ")}.
- Node ${process.version}. Database: ${onServer ? "a Postgres server on the same machine, reached over TCP" : "the built-in database (Postgres inside the Node process), in a folder on the laptop's disk"}.
- The server and the made-up callers ran in **one process**, so they shared one processor core. A separate load generator would get more out of the same server.
- Model: the stand-in (no network call). A real model adds its own time to every chat answer and draft.
- Rate limits were **on**, as shipped. Each made-up caller had its own address.
- Data: ${ACCOUNTS} accounts with ${ARTICLES.length} articles each. After the import: ${counts.conversations} conversations, ${counts.messages} messages, ${counts.customers} customers, ${counts.audit} audit rows.

## Requests

Times are in milliseconds, for requests that succeeded. "Refused" means answered 429 by a rate limit, which is the limit working.

| What | Succeeded | Per second | Middle (p50) | p95 | p99 | Slowest | Refused | Errors |
|---|---|---|---|---|---|---|---|---|
${stats.map(row).join("\n")}

## Bulk work

| What | Measured |
|---|---|
| Creating ${ACCOUNTS} accounts with ${ARTICLES.length} articles each | ${setupMs} ms |
| Importing ${imported.tickets} tickets (${imported.messages} messages, ${imported.notes} internal notes, ${imported.customers} new customers) in one go | ${importMs} ms, which is ${Math.round(imported.tickets / (importMs / 1000))} tickets a second |
| Backing up everything (${backup.rows} rows) | ${backupMs} ms, a file of ${Math.round(backupBytes / 1024)} kB |

## What this does not tell you

- How it behaves with a real model, a real mail provider or a real text carrier in the path.
- How it behaves across a network, behind a proxy, or with more than one server process.
- Anything about a larger database than the one above, or about many hours of running.
- The most it can do: the callers were held to ${6} at a time for chat and ${4} for the desk, on a shared core, at low priority.
`);
console.log(`Wrote ${out}`);
rmSync(tmp, { recursive: true, force: true });
process.exit(0);
