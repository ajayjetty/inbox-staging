import { describe, expect, it } from "vitest";
// @ts-expect-error a plain JavaScript script
import { checkSilentCatches, findSilentCatches } from "../scripts/check-silent-catches.mjs";

describe("QUALITY.md B5: a failure is never shown as an empty result", () => {
  it("an answer from an outside service that is not JSON is a stated failure, with what was received, not an empty object", async () => {
    const { readJson } = await import("../src/server/readJson");
    expect(await readJson(new Response(JSON.stringify({ id: "m-1" }), { status: 200 }))).toEqual({ id: "m-1" });
    const bad = await readJson<{ id?: string }>(new Response("<html>502 Bad Gateway</html>", { status: 200 }));
    expect(bad.notJson).toBe(true);
    expect(bad.id).toBeUndefined();
    expect(bad.message).toBe("The answer (HTTP 200) was not JSON: <html>502 Bad Gateway</html>");
  });

  it("a mail carrier that answers OK with something unreadable is reported as not sent, never as sent", async () => {
    const real = globalThis.fetch;
    process.env.INBOX_LIVE_SEND = "yes"; process.env.RESEND_API_KEY = "made-up-key"; process.env.INBOX_FROM_EMAIL = "help@harborbikes.example";
    try {
      const { carrierFor } = await import("../src/server/carriers");
      globalThis.fetch = (async () => new Response("<html>gateway error</html>", { status: 200 })) as typeof fetch;
      const unreadable = await carrierFor("email").send({ to: "ada.moreno@example.com", body: "Hello", fromName: "Harbor Bikes", subject: "Hi" } as any);
      expect(unreadable.ok).toBe(false);
      expect(unreadable.error).toMatch(/was not JSON/);
      globalThis.fetch = (async () => new Response(JSON.stringify({ id: "r-1" }), { status: 200 })) as typeof fetch;
      expect(await carrierFor("email").send({ to: "ada.moreno@example.com", body: "Hello", fromName: "Harbor Bikes", subject: "Hi" } as any)).toMatchObject({ ok: true, id: "r-1" });
    } finally { globalThis.fetch = real; for (const k of ["INBOX_LIVE_SEND", "RESEND_API_KEY", "INBOX_FROM_EMAIL"]) delete process.env[k]; }
  });

  it("the check finds an error thrown away in each of its three shapes, and passes one that is looked at", () => {
    const hit = (line: string) => checkSilentCatches([], [{ file: "x.ts", line: 1, text: line }]).problems.length;
    expect(hit("const d = await r.json().catch(() => ({}));")).toBe(1);
    expect(hit("try { risky(); } catch { return []; }")).toBe(1);
    expect(hit("const ok = await p.then(() => true, () => false);")).toBe(1);
    // On the reviewed list with a reason: passes. With no reason, or left on the list after the code is gone: fails.
    const entry = { file: "x.ts", has: ".catch(() => ({}))", why: "The original error is rethrown on the same line, so nothing is hidden." };
    expect(checkSilentCatches([entry], [{ file: "x.ts", line: 1, text: "const d = await r.json().catch(() => ({}));" }]).problems).toEqual([]);
    expect(checkSilentCatches([{ ...entry, why: "fine" }], [{ file: "x.ts", line: 1, text: "const d = await r.json().catch(() => ({}));" }]).problems.length).toBe(1);
    expect(checkSilentCatches([entry], []).problems.length).toBe(1);
    expect(checkSilentCatches([{ ...entry, why: "NOT ACCEPTABLE, kept visible here until it is fixed properly." }], [{ file: "x.ts", line: 1, text: "const d = await r.json().catch(() => ({}));" }]).problems.length).toBe(1);
  });

  it("the server's own code: every such place is on the reviewed list, and the one known bad one keeps the check failing", () => {
    const out = checkSilentCatches();
    expect(findSilentCatches().length).toBe(out.hits);
    // Exactly one problem is expected today: the time zone default in hours.ts, which is not fixed. When it is fixed,
    // take it off the list and change this to an empty list.
    expect(out.problems).toEqual(['hours.ts "catch { return "UTC"; }" is on the list as not acceptable and is not fixed yet']);
  });
});
