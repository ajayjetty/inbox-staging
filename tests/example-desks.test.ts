import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { boot, type Booted } from "./helper";

let t: Booted;
beforeAll(async () => { t = await boot(); });
afterAll(async () => { await t.stop(); });

describe("three complete example desks (task 188)", () => {
  for (const name of ["shop", "software", "service"] as const) {
    describe(`the ${name} desk`, () => {
      let accountId = 0, chatKey = "", cookie = "", sample: any, setup: any;
      const rows = async <T = any>(sql: string, params: unknown[] = []): Promise<T[]> => (await (await import("../src/server/db")).withAccount(accountId, (q) => q.query<T>(sql, params))).rows;

      it("loads into a new account: settings, teams, rules, articles, saved replies and made-up conversations, and sends nothing", async () => {
        const { createAccount } = await import("../src/server/people");
        const { loadExampleDesk, readExampleDesk } = await import("../src/server/exampleDesk");
        ({ sample, setup } = readExampleDesk(name));
        const made = await createAccount({ name: `Example ${name}`, ownerEmail: `owner@${name}-desk.example`, ownerName: "Owner", password: "made-up-example-pass" });
        accountId = made.accountId!; chatKey = made.chatKey!;
        const staff = { userId: (await (await import("../src/server/db")).sys((q) => q.query<{ id: number }>(`SELECT id FROM users WHERE account_id = $1`, [accountId]))).rows[0].id, accountId, name: "Owner", email: `owner@${name}-desk.example`, role: "owner", accountName: `Example ${name}`, textLine: null } as any;
        // A new account waits for a person. These tests are about what the chat says once a business turns answers on.
        await (await import("../src/server/db")).sys((q) => q.query(`UPDATE accounts SET web_chat_mode = 'answer' WHERE id = $1`, [accountId]));
        const out = await loadExampleDesk(staff, name);
        expect(out, JSON.stringify(out.problems)).toMatchObject({ ok: true, teams: 2, rules: 3, articles: 7, savedReplies: 2, conversations: 4, problems: [] });
        expect((await rows(`SELECT 1 FROM articles WHERE state = 'live'`)).length).toBe(7);
        expect((await rows(`SELECT 1 FROM teams`)).length).toBe(2);
        expect((await rows(`SELECT 1 FROM conversations`)).length).toBe(4);
        expect((await rows(`SELECT 1 FROM outbox`)).length).toBe(0);
        expect((await rows(`SELECT 1 FROM sent_messages WHERE channel <> 'web'`)).length).toBe(0);
        expect((await rows<{ timezone: string }>(`SELECT timezone FROM account_settings`))[0].timezone).toBe(setup.settings.timezone);
        // Loading it a second time doubles nothing.
        const again = await loadExampleDesk(staff, name);
        expect(again.ok).toBe(true);
        expect((await rows(`SELECT 1 FROM conversations`)).length).toBe(4);
        expect((await rows(`SELECT 1 FROM articles`)).length).toBe(7);
        expect((await rows(`SELECT 1 FROM teams`)).length).toBe(2);
        (await import("../src/server/api")).loginLimiter.reset();
        const res = await fetch(`${t.base}/api/login`, { method: "POST", headers: { "content-type": "application/json", "x-inbox": "1" }, body: JSON.stringify({ email: `owner@${name}-desk.example`, password: "made-up-example-pass" }) });
        cookie = (res.headers.get("set-cookie") ?? "").split(";")[0];
      });

      it("each made-up email lands with the team its routing rules name, with a draft waiting for a person", async () => {
        const teams = Object.fromEntries((await rows<{ id: number; name: string }>(`SELECT id, name FROM teams`)).map((r) => [r.id, r.name]));
        for (const [subject, team] of Object.entries(sample.expect as Record<string, string>)) {
          const c = (await rows<any>(`SELECT id, team_id, priority FROM conversations WHERE subject = $1`, [subject]))[0];
          expect(teams[c.team_id], `${name}: "${subject}"`).toBe(team);
        }
        const emails = await rows<{ id: number }>(`SELECT id FROM conversations WHERE channel = 'email'`);
        expect(emails.length).toBe(3);
        const drafts = await rows(`SELECT 1 FROM drafts WHERE status = 'waiting'`);
        // A subject the account said always goes to a person gets no draft from the AI, on email as on chat: it is
        // marked as needing a person. The other two emails each have a draft.
        const banned = setup.aiRules.alwaysPerson as string[];
        const onTheList = (sample.conversations as any[]).filter((c) => c.channel === "email" && banned.some((p) => c.text.toLowerCase().includes(p))).length;
        expect(drafts.length).toBe(3 - onTheList);
        const held = (await rows<any>(`SELECT c.id, c.needs_person, c.handoff FROM conversations c WHERE c.channel = 'email' AND NOT EXISTS (SELECT 1 FROM drafts d WHERE d.conversation_id = c.id)`));
        expect(held.length).toBe(onTheList);
        for (const h of held) {
          expect(h.needs_person).toBe(true);
          expect(h.handoff.reason).toBe("topic");
          const said = (await rows<{ body: string }>(`SELECT body FROM messages WHERE conversation_id = $1 AND sender = 'customer'`, [h.id]))[0].body.toLowerCase();
          expect(banned.some((p) => said.includes(p))).toBe(true);
        }
        // Two of the three examples include such an email, so the rule is seen working.
        if (name !== "software") expect(onTheList).toBe(1);
        const list = (await t.call(cookie, "/api/desk/conversations")).body.conversations;
        expect(list.length).toBe(4);
      });

      it("the chat answers each of its questions from the right article, and says it does not know the ones the articles do not cover", async () => {
        for (const [i, { q, article }] of (sample.questions as Array<{ q: string; article: string | null }>).entries()) {
          t.limiters.chat.reset();
          const out = (await t.pub("/api/public/chat", { key: chatKey, visitorKey: `${name}-question-visitor-${String(i).padStart(4, "0")}`, message: q })).body;
          if (article) { expect(out.source, `${name}: "${q}"`).toBe(article); expect(out.needsPerson).toBe(false); }
          else { expect(out.source, `${name}: "${q}"`).toBeNull(); expect(out.needsPerson, `${name}: "${q}"`).toBe(true); }
        }
        // None of it is visible from the demo accounts, and none of theirs from here.
        expect(JSON.stringify((await t.call(cookie, "/api/desk/customers")).body)).not.toMatch(/harborbikes|quill/i);
        expect(JSON.stringify((await t.call(t.cookieA, "/api/desk/conversations")).body)).not.toContain(sample.conversations[0].subject);
      });
    });
  }

  it("the command says how to use it, and refuses an example that does not exist", async () => {
    const { loadExampleDesk } = await import("../src/server/exampleDesk");
    expect(await loadExampleDesk({ accountId: t.accountA } as any, "bakery" as any)).toMatchObject({ ok: false, why: "Pick one of: shop, software, service." });
  });
});

describe("the first-run guide and removing the example data (task 195)", () => {
  let cookie = "", accountId = 0;
  const get = (p: string) => t.call(cookie, p).then((r) => r.body);
  const post = (p: string, b: unknown) => t.call(cookie, p, b).then((r) => r.body);
  it("a brand new account is told it is empty, with six steps none of which is done", async () => {
    const { createAccount } = await import("../src/server/people");
    const made = await createAccount({ name: "Fresh Start", ownerEmail: "owner@fresh-start.example", ownerName: "Owner", password: "made-up-fresh-pass" });
    accountId = made.accountId!;
    (await import("../src/server/api")).loginLimiter.reset();
    const res = await fetch(`${t.base}/api/login`, { method: "POST", headers: { "content-type": "application/json", "x-inbox": "1" }, body: JSON.stringify({ email: "owner@fresh-start.example", password: "made-up-fresh-pass" }) });
    cookie = (res.headers.get("set-cookie") ?? "").split(";")[0];
    const fr = await get("/api/desk/first-run");
    expect(fr).toMatchObject({ fresh: true, exampleConversations: 0, mayLoad: true, examples: ["shop", "software", "service"] });
    expect(fr.steps.map((s: any) => [s.key, s.done])).toEqual([["articles", false], ["try", false], ["send", false], ["chat", false], ["email", false], ["people", false]]);
  });

  it("loading an example ticks the steps it really does, and sending a draft ticks the next", async () => {
    expect(await post("/api/desk/example", { name: "service" })).toMatchObject({ ok: true, conversations: 4 });
    let fr = await get("/api/desk/first-run");
    expect(fr).toMatchObject({ fresh: false, exampleConversations: 4 });
    expect(Object.fromEntries(fr.steps.map((s: any) => [s.key, s.done]))).toEqual({ articles: true, try: true, send: false, chat: false, email: false, people: false });
    const { withAccount } = await import("../src/server/db");
    const draft = (await withAccount(accountId, (q) => q.query<{ id: number }>(`SELECT id FROM drafts WHERE status = 'waiting' ORDER BY id LIMIT 1`))).rows[0].id;
    expect((await post(`/api/desk/drafts/${draft}/send`, {})).sent).toBe(true);
    fr = await get("/api/desk/first-run");
    expect(fr.steps.find((s: any) => s.key === "send").done).toBe(true);
    // A real visitor on the chat ticks "chat"; the example's own chat did not.
    t.limiters.chat.reset();
    const key = (await (await import("../src/server/db")).sys((q) => q.query<{ chat_key: string }>(`SELECT chat_key FROM accounts WHERE id = $1`, [accountId]))).rows[0].chat_key;
    await t.pub("/api/public/chat", { key, visitorKey: "a-real-visitor-0000000001", message: "What is the call-out fee?" });
    expect((await get("/api/desk/first-run")).steps.find((s: any) => s.key === "chat").done).toBe(true);
  });

  it("removing the example takes out the made-up conversations and customers, keeps the settings, and leaves real conversations alone", async () => {
    const { withAccount } = await import("../src/server/db");
    const count = async (sql: string) => Number((await withAccount(accountId, (q) => q.query<{ n: number }>(sql))).rows[0].n);
    expect(await count(`SELECT count(*)::int AS n FROM conversations`)).toBe(5);
    const out = await post("/api/desk/example/remove", {});
    expect(out).toMatchObject({ ok: true, conversations: 4, customers: 3 });
    expect(await count(`SELECT count(*)::int AS n FROM conversations`)).toBe(1);
    expect(await count(`SELECT count(*)::int AS n FROM conversations WHERE imported_from = 'example'`)).toBe(0);
    expect(await count(`SELECT count(*)::int AS n FROM customers`)).toBe(0);
    expect(await count(`SELECT count(*)::int AS n FROM messages`)).toBe(2); // the real visitor's question and its answer
    expect(await count(`SELECT count(*)::int AS n FROM articles`)).toBe(7);
    expect(await count(`SELECT count(*)::int AS n FROM teams`)).toBe(2);
    expect((await get("/api/desk/audit/verify")).ok).toBe(true);
    expect(await post("/api/desk/example/remove", {})).toMatchObject({ ok: true, conversations: 0, customers: 0 });
    // It can be loaded afresh afterwards.
    expect(await post("/api/desk/example", { name: "service" })).toMatchObject({ ok: true, conversations: 4 });
    expect(await count(`SELECT count(*)::int AS n FROM conversations WHERE imported_from = 'example'`)).toBe(4);
  });

  it("only an admin or owner may load or remove an example", async () => {
    const { refusal } = await import("../src/server/roles");
    for (const p of ["/example", "/example/remove"]) { expect(refusal("agent", "POST", p)).toBeTruthy(); expect(refusal("admin", "POST", p)).toBeNull(); }
    expect(refusal("read_only", "GET", "/first-run")).toBeNull();
  });
});
