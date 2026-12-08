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

describe("a stuck model call (J5)", () => {
  it("every model request carries a time limit, and when it runs out the visitor is told a person will reply", async () => {
    const { setModelFetchForTests } = await import("../src/server/model");
    process.env.ANTHROPIC_API_KEY = "made-up-key-for-a-fake-server";
    const signals: unknown[] = [];
    setModelFetchForTests((async (_url: unknown, init?: RequestInit) => { signals.push(init?.signal); throw new DOMException("The operation timed out.", "TimeoutError"); }) as typeof fetch);
    let said: any;
    try { said = await t.pub("/api/public/chat", { key: "demo-harbor-bikes", visitorKey: "visitor-stuck-model-01", message: "What are your opening hours?" }); }
    finally { delete process.env.ANTHROPIC_API_KEY; setModelFetchForTests(null); }
    expect(signals.length).toBeGreaterThan(0);
    for (const s of signals) expect(s).toBeInstanceOf(AbortSignal);
    expect(said.status).toBe(200);
    expect(said.body.needsPerson).toBe(true);
    expect(said.body.reply).toMatch(/person/i);
    const row = (await t.rowsA<any>(`SELECT needs_person FROM conversations WHERE visitor_key = 'visitor-stuck-model-01'`))[0];
    expect(row.needs_person).toBe(true);
  });
});

describe("a failed model while drafting (J5)", () => {
  it("email is still filed, gets no draft, and a person is told why", async () => {
    const { setModelFetchForTests } = await import("../src/server/model");
    const { NO_DRAFT_NOTE } = await import("../src/server/answerer");
    process.env.ANTHROPIC_API_KEY = "made-up-key-for-a-fake-server";
    let calls = 0;
    setModelFetchForTests((async () => { calls++; throw new DOMException("The operation timed out.", "TimeoutError"); }) as typeof fetch);
    try { expect((await t.mailIn({ from: "stuck-draft@example.com", subject: "Returns", text: "Can I return an unused item within 30 days with the receipt?" })).status).toBe(200); }
    finally { delete process.env.ANTHROPIC_API_KEY; setModelFetchForTests(null); }
    expect(calls).toBeGreaterThan(0);
    const c = (await t.rowsA<any>(`SELECT id, needs_person FROM conversations WHERE visitor_email = 'stuck-draft@example.com'`))[0];
    expect(c.needs_person).toBe(true);
    expect((await t.rowsA(`SELECT 1 FROM drafts WHERE conversation_id = $1`, [c.id])).length).toBe(0);
    expect((await t.rowsA<any>(`SELECT body FROM messages WHERE conversation_id = $1 AND sender = 'system'`, [c.id])).map((m) => m.body)).toContain(NO_DRAFT_NOTE);
  });
});

describe("real-model faults, replayed for free", () => {
  const withReply = async <T>(reply: object, run: () => Promise<T>, bodies: any[] = []): Promise<T> => {
    const { setModelFetchForTests } = await import("../src/server/model");
    process.env.ANTHROPIC_API_KEY = "made-up-key-for-a-fake-server";
    setModelFetchForTests((async (_u: unknown, init?: RequestInit) => { bodies.push(JSON.parse(String(init?.body))); return new Response(JSON.stringify(reply), { status: 200 }); }) as typeof fetch);
    try { return await run(); } finally { delete process.env.ANTHROPIC_API_KEY; setModelFetchForTests(null); }
  };
  const thinkingOnly = { stop_reason: "max_tokens", content: [{ type: "thinking", thinking: "" }], usage: { input_tokens: 50, output_tokens: 100 } };

  it("a reply that is only thinking is a failed call, and each request leaves room for thinking", async () => {
    const { callModel, THINKING_ROOM } = await import("../src/server/model");
    const bodies: any[] = [];
    await expect(withReply(thinkingOnly, () => callModel("s", [{ role: "user", content: "x" }], 100), bodies)).rejects.toThrow(/cut off/);
    expect(bodies[0].max_tokens).toBe(100 + THINKING_ROOM);
  });

  it("when the model's suggestion cannot be read, no suggestion is stored, and the stand-in's guess is not shown", async () => {
    const { suggestFor } = await import("../src/server/suggest");
    const account = { id: t.accountA, name: "Harbor Bikes" } as any;
    const { id } = (await t.rowsA<any>(`SELECT id FROM conversations ORDER BY id LIMIT 1`))[0];
    const reading = { read: true, by: "stand-in", stop: false, wantsPerson: false, upset: true, thanks: false, language: null, topics: [] } as any;
    expect(await withReply(thinkingOnly, () => suggestFor(account, id, "This is ridiculous, where is my warranty?", reading))).toBeNull();
    expect((await t.rowsA<any>(`SELECT suggestion FROM conversations WHERE id = $1`, [id]))[0].suggestion).toBeNull();
  });

  it("a model's suggestion carries only the model's values", async () => {
    const { suggestFor } = await import("../src/server/suggest");
    const account = { id: t.accountA, name: "Harbor Bikes" } as any;
    const { id } = (await t.rowsA<any>(`SELECT id FROM conversations ORDER BY id LIMIT 1 OFFSET 1`))[0];
    const reading = { read: true, by: "stand-in", stop: false, wantsPerson: false, upset: true, thanks: false, language: null, topics: [] } as any;
    const reply = { stop_reason: "end_turn", content: [{ type: "text", text: '{"tag":"","priority":"urgent","team":""}' }], usage: { input_tokens: 5, output_tokens: 5 } };
    const got = await withReply(reply, () => suggestFor(account, id, "Where is my warranty?", reading));
    expect(got).toMatchObject({ by: "model", priority: "urgent" });
    expect(got?.tag).toBeUndefined();
  });
});

describe("word search does not decide what the model may see", () => {
  /** A model that answers from the line of the FACTS that holds `needle`, and a judge that gives `verdict` for each sentence. */
  const asModel = async (needle: string, answer: string, verdict: (facts: string[], n: number) => unknown, question: string, key: string) => {
    const { setModelFetchForTests } = await import("../src/server/model");
    process.env.ANTHROPIC_API_KEY = "made-up-key-for-a-fake-server";
    const kinds: string[] = [];
    setModelFetchForTests((async (_u: unknown, init: RequestInit) => {
      const b = JSON.parse(String(init.body)), system = String(b.system); let text = "UNKNOWN";
      if (system.startsWith("You classify")) text = JSON.stringify({ stop: false, wants_person: false, upset: false, thanks: false, language: "en", topics: [] });
      else if (system.startsWith("You write for")) { kinds.push("write"); if (system.includes(needle)) text = answer; }
      else if (system.startsWith("You check an answer")) {
        kinds.push("check"); const c = String(b.messages.at(-1).content);
        const lines = c.split("Articles:\n")[1].split("\n\nAnswer sentences:")[0].split("\n"), count = c.split("Answer sentences:\n")[1].split("\n").length;
        text = JSON.stringify(verdict(lines, count));
      }
      return new Response(JSON.stringify({ content: [{ type: "text", text }] }), { status: 200 });
    }) as unknown as typeof fetch);
    t.limiters.chat.reset();
    try { return { kinds, ...(await t.pub("/api/public/chat", { key: "demo-harbor-bikes", visitorKey: key, message: question })).body }; }
    finally { delete process.env.ANTHROPIC_API_KEY; setModelFetchForTests(null); }
  };
  const lineWith = (w: string) => (facts: string[], n: number) => ({ article: Array(n).fill(facts.findIndex((f) => f.includes(w)) + 1) });

  it("a question that shares no word with the article still reaches the model, and the source is the article that backs the answer", async () => {
    const r = await asModel("We do not ship complete bikes", "We do not ship complete bikes. Bikes are collected from the shop.", lineWith("complete bikes"), "Puedo recibir una bicicleta en casa?", "wording-visitor-00001");
    expect(r.kinds).toEqual(["write", "check"]);
    expect(r.source).toBe("Shipping"); expect(r.reply).toMatch(/do not ship complete bikes/);
  });

  it("the judging call is shown the customer's question, so a sentence that refers back to it can be judged", async () => {
    let seen = "";
    const { setModelFetchForTests } = await import("../src/server/model");
    process.env.ANTHROPIC_API_KEY = "made-up-key-for-a-fake-server";
    setModelFetchForTests((async (_u: unknown, init: RequestInit) => {
      const b = JSON.parse(String(init.body)), system = String(b.system); let text = "UNKNOWN";
      if (system.startsWith("You classify")) text = JSON.stringify({ stop: false, wants_person: false, upset: false, thanks: false, language: "en", topics: [] });
      else if (system.startsWith("You write for")) text = "An order at that time leaves the same working day.";
      else if (system.startsWith("You check an answer")) { seen = String(b.messages.at(-1).content); text = JSON.stringify({ article: [1] }); }
      return new Response(JSON.stringify({ content: [{ type: "text", text }] }), { status: 200 });
    }) as unknown as typeof fetch);
    t.limiters.chat.reset();
    try { await t.pub("/api/public/chat", { key: "demo-harbor-bikes", visitorKey: "wording-visitor-00007", message: "If I order a chain at 9am, when does it leave?" }); }
    finally { delete process.env.ANTHROPIC_API_KEY; setModelFetchForTests(null); }
    expect(seen).toMatch(/^Customer's question:\nIf I order a chain at 9am, when does it leave\?\n\nArticles:\n/);
  });

  it("an answer whose figure is in another article than the one that backs it is not shown", async () => {
    // 30 days is the returns rule. Here it is claimed of the warranty.
    const r = await asModel("Parts carry one year", "The warranty on parts is 30 days.", lineWith("Parts carry one year"), "How long are components guaranteed?", "wording-visitor-00002");
    expect(r.kinds).toEqual(["write", "check"]);
    expect(r.source ?? null).toBeNull(); expect(r.reply).not.toMatch(/30/);
  });

  it("one sentence may draw on two passages, and its figures may come from either, but not from a passage it does not name", async () => {
    const both = (facts: string[], n: number) => ({ article: Array(n).fill([facts.findIndex((f) => f.includes("standard service")) + 1, facts.findIndex((f) => f.includes("Tuesday to Saturday")) + 1]) });
    const r = await asModel("standard service", "A standard service takes two working days, and we are open Tuesday to Saturday, 10am to 6pm.", both, "How quickly can you look at my bike?", "wording-visitor-00005");
    expect(r.source).toBe("Repairs and service"); expect(r.reply).toMatch(/10am to 6pm/);
    // The same figures, but the judge names only the repairs passage: 10 and 6 are not in it.
    const one = (facts: string[], n: number) => ({ article: Array(n).fill([facts.findIndex((f) => f.includes("standard service")) + 1]) });
    const s = await asModel("standard service", "A standard service takes two working days, and we are open Tuesday to Saturday, 10am to 6pm.", one, "How quickly can you look at my bike?", "wording-visitor-00006");
    expect(s.source ?? null).toBeNull(); expect(s.reply).not.toMatch(/10am/);
  });

  it("a polite reply that claims nothing is not an answer: a person is asked", async () => {
    const r = await asModel("Opening hours", "Thanks for asking, happy to help with the opening hours.", (_f, n) => ({ article: Array(n).fill(-1) }), "Hello, could somebody help?", "wording-visitor-00003");
    expect(r.source ?? null).toBeNull(); expect(r.needsPerson).toBe(true);
    expect(r.kinds).toContain("write"); expect(r.reply).toMatch(/do not know/); expect(r.reply).not.toMatch(/opening hours/);
  });

  it("with no model, word search still decides, so the stand-in cannot wander", async () => {
    t.limiters.chat.reset();
    const r = (await t.pub("/api/public/chat", { key: "demo-harbor-bikes", visitorKey: "wording-visitor-00004", message: "Puedo recibir una bicicleta en casa?" })).body;
    expect(r.source ?? null).toBeNull();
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
