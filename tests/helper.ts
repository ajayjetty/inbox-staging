/** Test set-up: a fresh in-memory database with the demo data, the server on a free port, and two signed-in people. */
import crypto from "node:crypto";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";

process.env.INBOX_SECRET = "test-secret";
process.env.TWILIO_AUTH_TOKEN = "test-text-token";
process.env.INBOX_DATA_DIR = "";
process.env.INBOX_READER = "stand-in"; // the keyless word lists; tests/reader.test.ts proves the real path
delete process.env.ANTHROPIC_API_KEY;
delete process.env.INBOX_LIVE_SEND;

export type Booted = Awaited<ReturnType<typeof boot>>;

/**
 * Drop a test database on a server. Postgres's own autovacuum may be working in it, and an ordinary role may not end
 * that process, so the drop is tried again for a few seconds before it is reported.
 */
export async function dropTestDb(run: (sql: string) => Promise<unknown>, name: string): Promise<void> {
  for (let i = 0; ; i++) {
    try { await run(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`); return; }
    catch (e) { if ((e as { code?: string }).code !== "42501" || i >= 25) throw e; await new Promise((r) => setTimeout(r, 400)); }
  }
}

export async function boot() {
  const { openDb, withAccount, sys } = await import("../src/server/db");
  const { buildApp } = await import("../src/server/app");
  const { seedDemo, DEMO } = await import("../src/server/seed");
  const { inboxAddressFor, signBody } = await import("../src/server/emailAddress");
  const { textSignature, limiters } = await import("../src/server/inbound");
  // By default each test file gets its own built-in database in memory. With INBOX_TEST_DATABASE_URL set (a Postgres
  // server and a role that may create databases), each test file gets its own new database on that server instead:
  // the same tests, run against a real server.
  let dropServerDb = async () => {};
  if (process.env.INBOX_TEST_DATABASE_URL) {
    const pg = (await import("pg")).default;
    const admin = new URL(process.env.INBOX_TEST_DATABASE_URL), name = `inbox_t_${crypto.randomBytes(6).toString("hex")}`;
    const run = async (sql: string) => { const c = new pg.Client({ connectionString: admin.href }); await c.connect(); try { await c.query(sql); } finally { await c.end(); } };
    await run(`CREATE DATABASE ${name}`);
    const own = new URL(admin.href); own.pathname = `/${name}`;
    process.env.DATABASE_URL = own.href;
    dropServerDb = async () => { await (await import("../src/server/db")).closeDb(); await dropTestDb(run, name); };
  }
  await openDb("");
  if (process.env.INBOX_TEST_DATABASE_URL && (await import("../src/server/db")).databaseKind() !== "server") throw new Error("The tests were told to use a Postgres server but are not on one.");
  const { accountA, accountB } = await seedDemo();
  limiters.chat.reset(); limiters.enquiry.reset(); limiters.inbound.reset(); limiters.chatRead.reset();
  const server: Server = await new Promise((resolve) => { const s = buildApp().listen(0, "127.0.0.1", () => resolve(s)); });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  process.env.INBOX_PUBLIC_URL = base;

  const signIn = async (who: { email: string; password: string }): Promise<string> => {
    const res = await fetch(`${base}/api/login`, { method: "POST", headers: { "content-type": "application/json", "x-inbox": "1" }, body: JSON.stringify(who) });
    if (!res.ok) throw new Error(`sign-in failed: ${res.status}`);
    return (res.headers.get("set-cookie") ?? "").split(";")[0];
  };
  const cookieA = await signIn(DEMO.a.user), cookieB = await signIn(DEMO.b.user);
  const call = async (cookie: string, path: string, body?: unknown) => {
    const res = await fetch(`${base}${path}`, body === undefined ? { headers: { cookie } } : { method: "POST", headers: { cookie, "content-type": "application/json", "x-inbox": "1" }, body: JSON.stringify(body) });
    return { status: res.status, body: (await res.json().catch(() => ({}))) as any };
  };
  const pub = async (path: string, body?: unknown) => {
    const res = await fetch(`${base}${path}`, body === undefined ? {} : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return { status: res.status, body: (await res.json().catch(() => ({}))) as any };
  };
  const addressA = inboxAddressFor({ id: accountA, name: DEMO.a.name });
  /** Post a mail the way a forwarder does. `sign: false` leaves the signature off; a string puts that signature on. */
  const mailIn = async (mail: Record<string, unknown>, sign: boolean | string = true) => {
    const raw = JSON.stringify({ to: addressA, messageId: crypto.randomUUID(), ...mail });
    const headers: Record<string, string> = { "content-type": "application/json" };
    // Signed with the time, as a forwarder does. A string given as `sign` is used as the signature as it stands.
    headers["x-inbox-time"] = String(Date.now());
    if (sign === true) headers["x-inbox-signature"] = signBody(raw, headers["x-inbox-time"]); else if (typeof sign === "string") headers["x-inbox-signature"] = sign;
    const res = await fetch(`${base}/api/inbound/email`, { method: "POST", headers, body: raw });
    return { status: res.status, body: (await res.json().catch(() => ({}))) as any };
  };
  /** Post a text the way the carrier does. */
  const textIn = async (params: { From: string; To?: string; Body: string; MessageSid?: string }, sign: boolean | string = true) => {
    const p: Record<string, string> = { To: DEMO.a.textLine, MessageSid: `SM${crypto.randomBytes(8).toString("hex")}`, ...params };
    const url = `${base}/api/inbound/channel/text`;
    const headers: Record<string, string> = { "content-type": "application/x-www-form-urlencoded" };
    if (sign === true) headers["x-twilio-signature"] = textSignature(url, p, "test-text-token"); else if (typeof sign === "string") headers["x-twilio-signature"] = sign;
    const res = await fetch(url, { method: "POST", headers, body: new URLSearchParams(p).toString() });
    return { status: res.status, text: await res.text() };
  };
  const rowsA = async <T = any>(sql: string, params: unknown[] = []): Promise<T[]> => (await withAccount(accountA, (q) => q.query<T>(sql, params))).rows;
  const rowsB = async <T = any>(sql: string, params: unknown[] = []): Promise<T[]> => (await withAccount(accountB, (q) => q.query<T>(sql, params))).rows;
  const auditA = async (action: string) => rowsA(`SELECT * FROM audit WHERE action = $1 ORDER BY id`, [action]);
  const waitingDraft = async (conversationId: number) => (await rowsA(`SELECT * FROM drafts WHERE conversation_id = $1 AND status = 'waiting' ORDER BY id DESC LIMIT 1`, [conversationId]))[0];
  const userA = (await sys((q) => q.query<{ id: number }>(`SELECT id FROM users WHERE account_id = $1 ORDER BY id`, [accountA]))).rows[0].id;
  const stop = async () => { await new Promise((r) => server.close(() => r(null))); await dropServerDb(); };
  return { base, accountA, accountB, cookieA, cookieB, call, pub, mailIn, textIn, rowsA, rowsB, auditA, waitingDraft, addressA, userA, DEMO, stop, limiters };
}

/**
 * A real-model answer is followed by a second call: the model judges whether each sentence agrees with the articles.
 * A fake model that returns one fixed text would fail that call's shape and every answer would be refused. So a fake
 * passes each request through this first: for the agreement call it returns a verdict, its own or the test's. The sentences arrive as the answerer splits them, without their closing stop.
 */
export function agreementReply(body: any, verdict?: (sentences: string[]) => boolean[] | string): string | null {
  const system = String(body?.system ?? body?.messages?.[0]?.content ?? "");
  if (!system.startsWith("You check an answer")) return null;
  const content = String(body.messages.at(-1).content);
  const asked = content.split("Answer sentences:\n")[1].split("\n").map((l: string) => l.replace(/^\d+\. /, ""));
  const lines = content.split("Articles:\n")[1].split("\n\nAnswer sentences:")[0].split("\n");
  // "Yes" names the passage that shares most words with the sentence, as a reader would point to it.
  const stems = (x: string) => new Set(x.toLowerCase().match(/[a-z0-9]{2,}/g) ?? []);
  const nearest = (x: string) => { const w = stems(x); let at = 0, best = -1; lines.forEach((l: string, i: number) => { const n = [...stems(l)].filter((y) => w.has(y)).length; if (n > best) { best = n; at = i; } }); return at + 1; };
  // With no verdict given, the fake judges as a careful reader would: a sentence is backed when most of its words are
  // in one passage. This is the test's stand-in for the model only; the product itself never counts words.
  const share = (x: string) => { const w = [...stems(x)]; return w.length ? Math.max(...lines.map((l: string) => { const have = stems(l); return w.filter((y) => have.has(y)).length / w.length; })) : 1; };
  const v = verdict ? verdict(asked) : asked.map((x: string) => share(x) >= 0.6);
  // A string is sent as the model's raw reply, so a test can give a malformed one.
  if (typeof v === "string") return v;
  // A short line the passages do not back (a greeting, a sign-off with the business's name) is "no claim", as the model says of it.
  return JSON.stringify({ article: asked.map((x: string, i: number) => (v[i] ? nearest(x) : !verdict && stems(x).size <= 3 ? -1 : 0)) });
}
