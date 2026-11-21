import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFile } from "node:child_process";
import { boot, type Booted } from "./helper";

let t: Booted;
beforeAll(async () => { t = await boot(); });
afterAll(async () => { await t.stop(); });

describe("the forwarding example (task 90)", () => {
  // Run without blocking: the forwarder posts to this test's own server, which must stay free to answer.
  const run = (env: Record<string, string>) => new Promise<{ code: number; out: string }>((resolve) => {
    execFile("node", ["examples/forwarding/forward.mjs", "examples/forwarding/sample.eml"], { encoding: "utf8", timeout: 20_000, env: { ...process.env, INBOX_URL: t.base, ...env } },
      (err, stdout, stderr) => resolve({ code: err ? Number((err as { code?: number }).code ?? 1) : 0, out: `${stdout}${stderr}` }));
  });

  it("forwards the sample mail: the ticket has the sender, the copy, the customer's words without her signature, and a draft", async () => {
    const r = await run({ INBOX_SECRET: "test-secret", INBOX_ADDRESS: t.addressA });
    expect(r.out).toMatch(/^200 /);
    const c = (await t.rowsA(`SELECT * FROM conversations WHERE visitor_email = 'ana.reis@example.com'`))[0];
    expect(c).toMatchObject({ channel: "email", visitor_name: "Ana Reis", subject: "Frame warranty" });
    const m = (await t.rowsA(`SELECT body, full_body, cc FROM messages WHERE conversation_id = $1`, [c.id]))[0];
    expect(m.body).toBe("Hello,\n\nHow long is the warranty on a frame?");
    expect(m.full_body).toContain("Ana Reis"); expect(m.cc).toEqual(["rui.reis@example.com"]);
    expect((await t.waitingDraft(c.id)).body).toContain("five year warranty");
  });

  it("forwarding the same mail again files nothing new; a wrong secret is refused; missing settings stop it before any post", async () => {
    expect((await run({ INBOX_SECRET: "test-secret", INBOX_ADDRESS: t.addressA })).out).toMatch(/already received/);
    expect((await t.rowsA(`SELECT count(*)::int n FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE c.visitor_email = 'ana.reis@example.com' AND m.sender = 'customer'`))[0].n).toBe(1);
    const bad = await run({ INBOX_SECRET: "not-the-secret", INBOX_ADDRESS: t.addressA });
    expect(bad.code).toBe(1); expect(bad.out).toMatch(/^403 /);
    const none = await run({ INBOX_SECRET: "", INBOX_ADDRESS: "" });
    expect(none.code).toBe(2); expect(none.out).toMatch(/Set INBOX_SECRET/);
  });
});
