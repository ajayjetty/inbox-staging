import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { boot, type Booted } from "./helper";
// @ts-expect-error a plain JavaScript file with its own types beside it
import { InboxClient, InboxError } from "../clients/js/inbox-client.mjs";

let t: Booted;
let inbox: any, readOnly: any;
const calls: string[] = [];
beforeAll(async () => {
  t = await boot();
  const key = async (scopes: string[]) => (await t.call(t.cookieA, "/api/desk/api-keys", { name: `client ${scopes.join("+")}`, scopes })).body.key;
  // Every call the client makes in these tests is written down, to compare with the API description at the end.
  const spy: typeof fetch = (url, init) => { calls.push(`${init?.method ?? "GET"} ${new URL(String(url)).pathname.replace("/api/v1", "").replace(/\/\d+/g, "/{id}")}`); return fetch(url, init); };
  inbox = new InboxClient({ url: t.base + "/", key: await key(["read", "write"]), fetch: spy });
  readOnly = new InboxClient({ url: t.base, key: await key(["read"]) });
});
afterAll(async () => { await t.stop(); });

describe("the JavaScript client (task 167)", () => {
  it("needs a url and a key, and has no way to send", () => {
    expect(() => new InboxClient({ key: "k" })).toThrow(/url/);
    expect(() => new InboxClient({ url: "http://x.example" })).toThrow(/key/);
    const names = [...Object.keys(inbox.conversations), ...Object.keys(inbox.customers), ...Object.keys(inbox.articles), ...Object.getOwnPropertyNames(Object.getPrototypeOf(inbox))];
    expect(names.filter((n) => /send|approve|deliver/i.test(n))).toEqual([]);
  });

  it("reads: one page, every page as an iterator, one item, and a customer by email", async () => {
    const first = await inbox.conversations.list({ limit: 2 });
    expect(first.data.length).toBe(2);
    expect(first.next_after).toBe(first.data[1].id);
    const all: any[] = [];
    for await (const c of inbox.conversations.all({ limit: 2 })) all.push(c);
    expect(all.length).toBe((await t.rowsA(`SELECT 1 FROM conversations WHERE merged_into IS NULL AND NOT junk`)).length);
    expect(new Set(all.map((c) => c.id)).size).toBe(all.length);
    const one = await inbox.conversations.get(all[0].id);
    expect(one.messages.length).toBeGreaterThan(0);
    expect((await inbox.conversations.messages(all[0].id, { limit: 1 })).data.length).toBe(1);
    const msgs: any[] = []; for await (const m of inbox.conversations.allMessages(all[0].id)) msgs.push(m);
    expect(msgs.length).toBe(one.messages.length);
    const people: any[] = []; for await (const c of inbox.customers.all()) people.push(c);
    const withEmail = people.find((c) => c.email);
    expect((await inbox.customers.findByEmail(withEmail.email.toUpperCase())).id).toBe(withEmail.id);
    expect(await inbox.customers.findByEmail("nobody.here@example.com")).toBeNull();
    expect((await inbox.customers.get(withEmail.id)).email).toBe(withEmail.email);
    expect((await inbox.customers.list({ limit: 1 })).data.length).toBe(1);
    // A date object works where the API wants a time.
    expect((await inbox.conversations.list({ updated_since: new Date("2999-01-01") })).data).toEqual([]);
  });

  it("writes: files a message once, leaves a draft that waits, adds a note, and saves articles; nothing is sent", async () => {
    const outbox = (await t.rowsA(`SELECT 1 FROM outbox`)).length;
    const filed = await inbox.conversations.file({ channel: "email", externalId: "client-test-1", subject: "From the client", message: "Do you ship complete bikes?", customer: { name: "Ivo Marsh", email: "ivo.marsh@example.com" } });
    expect(filed).toMatchObject({ filed: true, sent_to_customer: false });
    expect((await inbox.conversations.file({ channel: "email", externalId: "client-test-1", message: "Do you ship complete bikes?", customer: { email: "ivo.marsh@example.com" } })).filed).toBe(false);
    const draft = await inbox.conversations.leaveDraft(filed.conversation_id, "Hello Ivo, bikes are collected from the shop.");
    expect(draft).toMatchObject({ status: "waiting", sent_to_customer: false });
    expect((await inbox.conversations.addNote(filed.conversation_id, "Checked with the workshop.")).id).toBeGreaterThan(0);
    const made = await inbox.articles.create({ title: "Gift cards", body: "Gift cards never expire.", state: "draft" });
    expect((await inbox.articles.replace(made.id, { title: "Gift cards", body: "Gift cards never expire and can be used in the shop.", state: "live" })).version).toBe(2);
    expect((await inbox.articles.get(made.id)).state).toBe("live");
    expect((await inbox.articles.list({ state: "live" })).data.some((a: any) => a.id === made.id)).toBe(true);
    expect((await t.rowsA(`SELECT 1 FROM outbox`)).length).toBe(outbox);
  });

  it("turns a refusal into an InboxError with the server's own words", async () => {
    const err = async (p: Promise<unknown>) => p.then(() => null, (e) => e);
    const missing = await err(inbox.articles.get(999999));
    expect(missing).toBeInstanceOf(InboxError);
    expect(missing).toMatchObject({ status: 404, code: "not_found", message: "There is no such article." });
    expect(await err(readOnly.conversations.addNote(1, "x"))).toMatchObject({ status: 403, code: "forbidden" });
    expect(await err(new InboxClient({ url: t.base, key: "ibx_1_" + "A".repeat(43) }).articles.list())).toMatchObject({ status: 401, code: "unauthorized" });
    (await import("../src/server/publicApi")).resetWrongKeysForTests();
    expect(await err(inbox.conversations.get("abc"))).toMatchObject({ code: "bad_request" });
    expect(await err(inbox.conversations.list({ status: "done" }))).toMatchObject({ status: 400 });
    expect(await err(new InboxClient({ url: "http://127.0.0.1:1", key: "k", timeoutMs: 2000 }).articles.list())).toMatchObject({ status: 0, code: "network" });
  });

  it("waits and tries a read again when told 'too many requests', and never repeats a write", async () => {
    let n = 0;
    const flaky: typeof fetch = async () => (++n <= 2 ? new Response(JSON.stringify({ error: { code: "too_many_requests", message: "Too many requests." } }), { status: 429 }) : new Response(JSON.stringify({ data: [], next_after: null }), { status: 200 }));
    expect(await new InboxClient({ url: "http://x.example", key: "k", fetch: flaky }).articles.list()).toEqual({ data: [], next_after: null });
    expect(n).toBe(3);
    n = 0;
    await expect(new InboxClient({ url: "http://x.example", key: "k", fetch: flaky }).conversations.addNote(1, "x")).rejects.toMatchObject({ status: 429 });
    expect(n).toBe(1);
    n = -10; // never recovers within two retries
    const never: typeof fetch = async () => new Response(JSON.stringify({ error: { code: "too_many_requests", message: "Too many requests." } }), { status: 429 });
    await expect(new InboxClient({ url: "http://x.example", key: "k", fetch: never, retries: 1 }).articles.list()).rejects.toMatchObject({ status: 429 });
  });

  it("has a method for every address in the API description", async () => {
    const spec: any = (await import("../src/server/apiSpec")).buildSpec();
    const described = Object.entries(spec.paths).flatMap(([p, ops]) => Object.keys(ops as object).map((m) => `${m.toUpperCase()} ${p}`)).sort();
    expect([...new Set(calls)].sort()).toEqual(described);
  });
});
