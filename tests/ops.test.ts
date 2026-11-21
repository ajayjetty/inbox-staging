import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { boot, type Booted } from "./helper";

let t: Booted;
beforeAll(async () => { t = await boot(); });
afterAll(async () => { for (const k of ["INBOX_METRICS_TOKEN", "INBOX_LOG"]) delete process.env[k]; (await import("../src/server/log")).removeLogScrubber(); await t.stop(); });
const metrics = async (key?: string) => { const res = await fetch(`${t.base}/metrics`, { headers: key ? { authorization: `Bearer ${key}` } : {} }); return { status: res.status, text: await res.text(), type: res.headers.get("content-type") ?? "" }; };

describe("health, metrics and logs (task 178)", () => {
  it("the health address says the server is up and can reach its database, and nothing else", async () => {
    const res = await fetch(`${t.base}/healthz`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("the metrics address does not exist without a key, or with a wrong one", async () => {
    expect((await metrics()).status).toBe(404);
    expect((await metrics("anything")).status).toBe(404);
    process.env.INBOX_METRICS_TOKEN = "made-up-metrics-key-0001";
    expect((await metrics()).status).toBe(404);
    expect((await metrics("made-up-metrics-key-0002")).status).toBe(404);
    expect((await metrics("made-up-metrics-key-000")).status).toBe(404);
  });

  it("with the key it gives counts by route pattern and whole-install totals, with no address, name, id or word a customer wrote", async () => {
    (await import("../src/server/metrics")).resetMetricsForTests();
    const id = (await t.rowsA<{ id: number }>(`SELECT id FROM conversations ORDER BY id LIMIT 1`))[0].id;
    await t.call(t.cookieA, `/api/desk/conversations/${id}`);
    await t.call(t.cookieA, `/api/desk/conversations/${id}`);
    await t.call(t.cookieA, `/api/desk/consents?address=ada.moreno%40example.com`);
    await t.pub("/api/public/chat", { key: "demo-harbor-bikes", visitorKey: "metrics-visitor-00000001", message: "My phone is +1 202 555 0143 and I am Ada Moreno" });
    await fetch(`${t.base}/api/desk/conversations/${id}`); // not signed in
    await fetch(`${t.base}/no/such/page?email=ada.moreno@example.com`);
    const m = await metrics("made-up-metrics-key-0001");
    expect(m.status).toBe(200);
    expect(m.type).toMatch(/^text\/plain/);
    expect(m.text).toContain('inbox_http_requests_total{method="GET",route="/api/desk/conversations/:id",status="2xx"} 2');
    // A request turned away before it reached a route (here: not signed in) is counted as refused, with no address at all.
    expect(m.text).toContain('inbox_http_requests_total{method="GET",route="refused",status="4xx"} 1');
    expect(m.text).toContain('inbox_http_requests_total{method="POST",route="/api/public/chat",status="2xx"} 1');
    expect(m.text).toContain('route="unmatched",status="4xx"} 1');
    expect(m.text).toMatch(/inbox_http_request_seconds_count \d+/);
    expect(m.text).toMatch(/inbox_database_ok 1\n/);
    expect(m.text).toMatch(/inbox_schema_step \d+\n/);
    expect(m.text).toMatch(/inbox_accounts 2\n/);
    expect(m.text).toMatch(/inbox_conversations_open \d+\n/);
    expect(m.text).not.toMatch(/@|ada|moreno|555|harbor|quill|visitor/i);
    expect(m.text).not.toContain(`/conversations/${id}`);
    // Every line is a comment or "name{labels} number".
    for (const line of m.text.trim().split("\n")) expect(line, line).toMatch(/^(# (HELP|TYPE) \w+ .+|\w+(\{[^}]*\})? -?[\d.]+)$/);
  });

  it("the scrubber takes addresses, phone numbers, long numbers, card numbers, keys and passwords out of a line", async () => {
    const { scrub } = await import("../src/server/log");
    const cases: Array<[string, string]> = [
      ['duplicate key value violates unique constraint "users_email_key" Key (email)=(maya@harborbikes.example) already exists.', 'duplicate key value violates unique constraint "users_email_key" Key (email)=([email]) already exists.'],
      ["[text-in] a message from +1 (202) 555-0143 was dropped", "[text-in] a message from [phone] was dropped"],
      ["could not send to 202-555-0143 or 202.555.0143", "could not send to [phone] or [phone]"],
      ["carrier said: invalid recipient 12025550143", "carrier said: invalid recipient [number]"],
      ["card 4242 4242 4242 4242 in the body", "card [card number removed] in the body"],
      ["bad key ibx_3_AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde", "bad key ibx_3_[key]"],
      ["connect ECONNREFUSED postgres://inbox:hunter2secret@db:5432/inbox", "connect ECONNREFUSED postgres://inbox:[password]@db:5432/inbox"],
    ];
    for (const [input, want] of cases) expect(scrub(input), input).toBe(want);
    for (const fine of ["[timers] account 3: relation does not exist", "Inbox is listening on http://localhost:4100", "GET /api/desk/conversations/:id 200 12ms", "upgraded from step 1 to 2", "ticket 4821 was solved in 35 minutes"]) expect(scrub(fine)).toBe(fine);
  });

  it("once installed, everything printed is scrubbed, and in JSON form a request line has the route pattern and no address, query or caller", async () => {
    const { installLogScrubber, removeLogScrubber } = await import("../src/server/log");
    removeLogScrubber();
    const lines: string[] = [], real = { log: console.log, warn: console.warn, error: console.error };
    console.log = console.warn = console.error = (...a: unknown[]) => { lines.push(a.join(" ")); };
    process.env.INBOX_LOG = "json";
    try {
      installLogScrubber("json");
      console.error("[chat]", new Error("insert failed for ada.moreno@example.com, phone +12025550143"));
      console.log("plain", { nested: "leo@harborbikes.example" });
      const id = (await t.rowsA<{ id: number }>(`SELECT id FROM conversations ORDER BY id LIMIT 1`))[0].id;
      await fetch(`${t.base}/api/desk/conversations/${id}?token=very-secret-value&email=ada.moreno@example.com`, { headers: { cookie: t.cookieA, "x-forwarded-for": "203.0.113.77" } });
      await fetch(`${t.base}/healthz`);
    } finally { removeLogScrubber(); Object.assign(console, real); delete process.env.INBOX_LOG; }
    const parsed = lines.map((l) => JSON.parse(l));
    expect(parsed[0]).toMatchObject({ level: "error", msg: "[chat] insert failed for [email], phone [phone]" });
    expect(parsed[1]).toMatchObject({ level: "info", msg: 'plain {"nested":"[email]"}' });
    const request = parsed.map((p) => { try { return JSON.parse(p.msg); } catch { return null; } }).filter((x) => x?.event === "request");
    expect(request).toEqual([{ event: "request", method: "GET", route: "/api/desk/conversations/:id", status: 200, ms: expect.any(Number) }]); // the health check is not logged
    const all = lines.join("\n");
    expect(all).not.toMatch(/very-secret-value|ada\.moreno|203\.0\.113\.77|127\.0\.0\.1|cookie|inbox_session/);
    for (const p of parsed) expect(Number.isNaN(Date.parse(p.t))).toBe(false);
  });

  it("a server that keeps data refuses to start without a real secret, or with live sending and no public https address (security finding F15)", async () => {
    const { ENV } = await import("../src/server/env");
    const keep = { ...process.env };
    const check = (env: Record<string, string>, demo = false) => { for (const k of ["INBOX_DATA_DIR", "DATABASE_URL", "INBOX_SECRET", "INBOX_LIVE_SEND", "INBOX_PUBLIC_URL"]) delete process.env[k]; Object.assign(process.env, env); return ENV.startProblems(demo); };
    try {
      const good = "k3J9s8Qp2Lm4Xz7Vb1Nc6Rt0Yh5Wd8Fa";
      expect(check({})).toEqual([]); // keeps nothing (in memory): nothing to protect across restarts
      expect(check({ INBOX_DATA_DIR: "./data" })[0]).toMatch(/INBOX_SECRET is not set/);
      expect(check({ DATABASE_URL: "postgres://x@y/z" })[0]).toMatch(/INBOX_SECRET is not set/);
      expect(check({ INBOX_DATA_DIR: "./data", INBOX_SECRET: "short" })[0]).toMatch(/too short/);
      expect(check({ INBOX_DATA_DIR: "./data", INBOX_SECRET: "demo-only-secret-not-for-real-use" })[0]).toMatch(/placeholder/);
      expect(check({ INBOX_DATA_DIR: "./data", INBOX_SECRET: good })).toEqual([]);
      expect(check({ INBOX_DATA_DIR: "./data", INBOX_SECRET: good, INBOX_LIVE_SEND: "yes", INBOX_PUBLIC_URL: "http://localhost:4100" })[0]).toMatch(/not an https address/);
      expect(check({ INBOX_DATA_DIR: "./data", INBOX_SECRET: good, INBOX_LIVE_SEND: "yes", INBOX_PUBLIC_URL: "https://desk.harborbikes.example" })).toEqual([]);
      expect(check({ INBOX_DATA_DIR: "./data" }, true)).toEqual([]); // the demo is let through
    } finally { for (const k of Object.keys(process.env)) if (!(k in keep)) delete process.env[k]; Object.assign(process.env, keep); }
  });

  it("when the database cannot be reached, the health address says so with a 503 (run last: it disconnects the database)", async () => {
    const { closeDb } = await import("../src/server/db");
    const was = process.env.DATABASE_URL;
    await closeDb();
    process.env.DATABASE_URL = "postgres://nobody@127.0.0.1:1/none";
    try {
      // "Who am I" with the database gone is a failure (500). It must not say "please sign in" (401), which would be a lie about why.
      expect((await fetch(`${t.base}/api/me`, { headers: { cookie: t.cookieA } })).status).toBe(500);
      expect((await fetch(`${t.base}/api/logout`, { method: "POST", headers: { cookie: t.cookieA } })).status).toBe(500);
      const res = await fetch(`${t.base}/healthz`);
      expect(res.status).toBe(503);
      expect(await res.json()).toEqual({ ok: false });
      process.env.INBOX_METRICS_TOKEN = "made-up-metrics-key-0001";
      expect((await metrics("made-up-metrics-key-0001")).text).toMatch(/inbox_database_ok 0\n/);
    } finally { await closeDb(); if (was === undefined) delete process.env.DATABASE_URL; else process.env.DATABASE_URL = was; }
  });
});
