import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { boot, type Booted } from "./helper";

let t: Booted;
beforeAll(async () => { t = await boot(); });
afterAll(async () => { await t.stop(); });

describe("every address from outside refuses a malformed input plainly (B4, B6)", () => {
  const LEAK = /node_modules|at \w+ \(|\.ts:\d|SELECT |syntax error|relation "|TypeError|claude-|sk-/i;
  const shapes: unknown[] = [{}, [], { key: 5 }, { key: { a: 1 }, message: ["x"] }, { key: "demo-harbor-bikes", visitorKey: { a: 1 }, message: 7 }, { email: 1, password: {} }, { to: 5, from: [], text: {} }, { events: "x", entry: 3, t: {} }];
  it("no public POST answers 500 or leaks internals, for any shape of body", async () => {
    const { buildApp } = await import("../src/server/app");
    const posts: string[] = [];
    for (const l of (buildApp() as any)._router.stack) if (l.route?.methods?.post && !String(l.route.path).startsWith("/api/desk")) posts.push(String(l.route.path).replace(":key", "demo-harbor-bikes").replace(":name", "text").replace(":id", "1"));
    expect(posts.length).toBeGreaterThan(10);
    const problems: string[] = [];
    for (const p of posts) for (const body of shapes) {
      t.limiters.chat.reset(); t.limiters.enquiry.reset(); (await import("../src/server/api")).loginLimiter.reset();
      const res = await fetch(`${t.base}${p}`, { method: "POST", headers: { "content-type": "application/json", "x-inbox": "1" }, body: JSON.stringify(body) });
      const text = await res.text();
      if (res.status >= 500) problems.push(`${p} ${JSON.stringify(body)}: ${res.status}`);
      if (LEAK.test(text)) problems.push(`${p}: leaks ${text.slice(0, 80)}`);
    }
    expect(problems).toEqual([]);
  });
});

describe("every change to a record says old value, new value, who, when and which request (J1)", () => {
  it("status, assignment, priority, a draft's words and a take-over", async () => {
    await t.mailIn({ from: "audit.row@example.com", subject: "Row", text: "How long is the warranty on a frame?" });
    const id = (await t.rowsA<{ id: number }>(`SELECT id FROM conversations WHERE visitor_email = 'audit.row@example.com'`))[0].id;
    const last = async (action: string) => (await t.rowsA<any>(`SELECT * FROM audit WHERE conversation_id = $1 AND action = $2 ORDER BY id DESC LIMIT 1`, [id, action]))[0];
    await t.call(t.cookieA, `/api/desk/conversations/${id}/status`, { status: "waiting_customer" });
    expect((await last("status_changed")).detail).toMatchObject({ from: "open", to: "waiting_customer" });
    await t.call(t.cookieA, `/api/desk/conversations/${id}/assign`, { userId: t.userA });
    expect((await last("assigned")).detail).toEqual({ from: null, to: t.userA });
    await t.call(t.cookieA, `/api/desk/conversations/${id}/assign`, { userId: null });
    expect((await last("assigned")).detail).toEqual({ from: t.userA, to: null });
    await t.call(t.cookieA, `/api/desk/conversations/${id}/priority`, { priority: "high" });
    const p = await last("priority_set");
    expect(p.detail).toMatchObject({ from: "normal", priority: "high" });
    expect(p.actor).toBe(`person:${t.userA}`);
    expect(p.request_id).toMatch(/^[0-9a-f-]{36}$/);
    expect((await last("assigned")).request_id).not.toBe(p.request_id);
    const d = await t.waitingDraft(id);
    await t.call(t.cookieA, `/api/desk/drafts/${d.id}/send`, { body: "Frames carry five years. My test card 4242 4242 4242 4242." });
    const e = await last("draft_edited");
    expect(e.detail.from).toBe(d.body);
    expect(e.detail.to).toContain("[card number removed]");
    expect((await t.call(t.cookieA, "/api/desk/audit/verify")).body.ok).toBe(true);
  });
});

describe("every model call is recorded with size and time (J2)", () => {
  it("a call through the real path stores tokens and milliseconds", async () => {
    const { callModel, setModelFetchForTests } = await import("../src/server/model");
    process.env.ANTHROPIC_API_KEY = "made-up-key-for-a-fake-server";
    setModelFetchForTests((async () => { await new Promise((r) => setTimeout(r, 25)); return new Response(JSON.stringify({ content: [{ type: "text", text: "ok" }], usage: { input_tokens: 11, output_tokens: 7 } }), { status: 200 }); }) as unknown as typeof fetch);
    try { await callModel("s", [{ role: "user", content: "hello" }], 10, { accountId: t.accountA, kind: "timing-test" }); }
    finally { delete process.env.ANTHROPIC_API_KEY; setModelFetchForTests(null); }
    const r = (await t.rowsA<any>(`SELECT * FROM model_calls WHERE kind = 'timing-test'`))[0];
    expect(r).toMatchObject({ input_tokens: 11, output_tokens: 7 });
    expect(r.duration_ms).toBeGreaterThanOrEqual(20);
  });
});

describe("the build checks can fail (not only pass)", () => {
  it("word matching, single paths and deletes each catch a planted breach", async () => {
    const { mkdtempSync, writeFileSync, rmSync } = await import("node:fs");
    const { tmpdir } = await import("node:os"); const path = await import("node:path");
    // @ts-expect-error plain JavaScript scripts
    const { checkWords } = await import("../scripts/check-no-word-decisions.mjs");
    // @ts-expect-error plain JavaScript scripts
    const { checkRules } = await import("../scripts/check-rules.mjs");
    const dir = mkdtempSync(path.join(tmpdir(), "inbox-check-"));
    try {
      writeFileSync(path.join(dir, "bad.ts"), `import { x } from "./standInReader"; if (msg.includes("refund")) go(); fetch("https://api.anthropic.com/v1/messages"); q("INSERT INTO audit (a) VALUES (1)"); q("DELETE FROM customers_copy"); q("x"); import y from "../../examples/z";`);
      const words = checkWords(dir, []).problems.join(" ");
      expect(words).toMatch(/no review/); expect(words).toMatch(/imports the stand-in/);
      const rules = checkRules(dir, {}).join(" ");
      for (const m of [/A2:/, /A6: bad.ts calls a model/, /A6: bad.ts writes audit/, /K3:/]) expect(rules).toMatch(m);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});
