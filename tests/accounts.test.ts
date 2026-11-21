import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFile } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { boot, type Booted } from "./helper";

let t: Booted;
beforeAll(async () => { t = await boot(); });
afterAll(async () => { await t.stop(); });
const login = async (email: string, password: string) => { (await import("../src/server/api")).loginLimiter.reset(); const res = await fetch(`${t.base}/api/login`, { method: "POST", headers: { "content-type": "application/json", "x-inbox": "1" }, body: JSON.stringify({ email, password }) }); return { status: res.status, cookie: (res.headers.get("set-cookie") ?? "").split(";")[0] }; };

describe("a new account for a new client (task 153)", () => {
  let cookie = "", chatKey = "", accountId = 0;
  it("is made empty, with one owner, and refuses bad input and an email already in use", async () => {
    const { createAccount } = await import("../src/server/people");
    expect(await createAccount({ name: "", ownerEmail: "a@b.example", ownerName: "A", password: "long-enough-pass" })).toMatchObject({ ok: false });
    expect(await createAccount({ name: "X", ownerEmail: "not-an-email", ownerName: "A", password: "long-enough-pass" })).toMatchObject({ ok: false });
    expect(await createAccount({ name: "X", ownerEmail: "a@b.example", ownerName: "A", password: "short" })).toMatchObject({ ok: false });
    expect(await createAccount({ name: "X", ownerEmail: t.DEMO.a.user.email.toUpperCase(), ownerName: "A", password: "long-enough-pass" })).toMatchObject({ ok: false, why: expect.stringMatching(/already signs in/) });
    const out = await createAccount({ name: "Fernhill Dental", ownerEmail: "Priya@fernhill.example", ownerName: "Priya", password: "made-up-first-pass" });
    expect(out.ok).toBe(true);
    expect(out.chatKey).toMatch(/^fernhill-dental-[0-9a-f]{10}$/);
    chatKey = out.chatKey!; accountId = out.accountId!;
    expect(accountId).not.toBe(t.accountA);
    const got = await login("priya@fernhill.example", "made-up-first-pass");
    expect(got.status).toBe(200);
    cookie = got.cookie;
    expect((await t.call(cookie, "/api/me")).body).toMatchObject({ account: "Fernhill Dental", role: "owner" });
  });

  it("sees nothing of any other account, and no other account sees it", async () => {
    for (const path of ["/api/desk/conversations", "/api/desk/customers", "/api/desk/articles", "/api/desk/outbox"]) {
      const body = (await t.call(cookie, path)).body;
      expect(JSON.stringify(body), path).not.toMatch(/harbor|quill|example\.com/i);
    }
    expect((await t.call(cookie, "/api/desk/conversations")).body.conversations).toEqual([]);
    const aConv = (await t.rowsA<{ id: number }>(`SELECT id FROM conversations LIMIT 1`))[0].id;
    expect((await t.call(cookie, `/api/desk/conversations/${aConv}`)).status).toBe(404);
    expect((await t.call(cookie, "/api/desk/people")).body.people.map((p: any) => p.email)).toEqual(["priya@fernhill.example"]);
    // Its own chat works with its own key, and lands only in its own list.
    const said = await t.pub("/api/public/chat", { key: chatKey, visitorKey: "fernhill-visitor-0001", message: "Do you take new patients?" });
    expect(said.status).toBe(200);
    expect((await t.call(cookie, "/api/desk/conversations")).body.conversations.length).toBe(1);
    expect(JSON.stringify((await t.call(t.cookieA, "/api/desk/conversations")).body)).not.toContain("new patients");
    const v = (await t.call(cookie, "/api/desk/audit/verify")).body;
    expect(v.ok).toBe(true);
  });

  it("the owner changes the first password: the old one is needed, every session ends, the old one stops working", async () => {
    expect((await t.call(cookie, "/api/desk/my-password", { current: "wrong-guess-here", next: "a-new-made-up-pass" })).body).toMatchObject({ ok: false, why: "That is not your current password." });
    expect((await t.call(cookie, "/api/desk/my-password", { current: "made-up-first-pass", next: "short" })).body).toMatchObject({ ok: false });
    expect((await t.call(cookie, "/api/desk/my-password", { current: "made-up-first-pass", next: "made-up-first-pass" })).body).toMatchObject({ ok: false });
    expect((await t.call(cookie, "/api/desk/my-password", { current: "made-up-first-pass", next: "a-new-made-up-pass" })).body).toEqual({ ok: true });
    expect((await t.call(cookie, "/api/me")).status).toBe(401);
    expect((await login("priya@fernhill.example", "made-up-first-pass")).status).toBe(401);
    expect((await login("priya@fernhill.example", "a-new-made-up-pass")).status).toBe(200);
    const { withAccount } = await import("../src/server/db");
    const rows = (await withAccount(accountId, (q) => q.query(`SELECT action, detail FROM audit WHERE action IN ('account_created','password_changed') ORDER BY id`))).rows;
    expect(rows.map((r: any) => r.action)).toEqual(["account_created", "password_changed"]);
    expect(JSON.stringify(rows)).not.toContain("made-up");
  });

  it("the command makes an account in a data folder, prints the first password once, and refuses to run without a folder", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "inbox-new-account-"));
    const run = (env: Record<string, string>, args: string[]) => new Promise<{ code: number; out: string }>((resolve) => {
      execFile(path.resolve("node_modules/.bin/tsx"), ["scripts/new-account.mts", ...args], { env: { PATH: process.env.PATH ?? "", ...env }, timeout: 60_000 }, (err, stdout, stderr) => resolve({ code: err ? ((err as any).code ?? 1) : 0, out: stdout + stderr }));
    });
    try {
      expect((await run({ INBOX_SECRET: "made-up-secret-for-test" }, ["Birch Lane Vets", "owner@birchlane.example", "Sam"])).out).toMatch(/Set INBOX_DATA_DIR/);
      const made = await run({ INBOX_DATA_DIR: dir, INBOX_SECRET: "made-up-secret-for-test" }, ["Birch Lane Vets", "owner@birchlane.example", "Sam"]);
      expect(made.code, made.out).toBe(0);
      expect(made.out).toMatch(/Created account 1: Birch Lane Vets/);
      expect(made.out).toMatch(/First password\s+\S{16}/);
      expect(made.out).toMatch(/Chat key\s+birch-lane-vets-[0-9a-f]{10}/);
      expect(made.out).toMatch(/Nothing was sent to anyone/);
      const again = await run({ INBOX_DATA_DIR: dir, INBOX_SECRET: "made-up-secret-for-test" }, ["Birch Lane Vets", "owner@birchlane.example", "Sam"]);
      expect(again.code).toBe(1);
      expect(again.out).toMatch(/already signs in/);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }, 150_000);
});
