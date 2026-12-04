import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import SwaggerParser from "@apidevtools/swagger-parser";
import { boot, type Booted } from "./helper";

let t: Booted;
let spec: any;
const keys: Record<string, string> = {};
const V1 = "/api/v1";
const api = async (key: string | null, method: string, path: string, body?: unknown) => {
  const res = await fetch(`${t.base}${V1}${path}`, { method: method.toUpperCase(), headers: { ...(key ? { authorization: `Bearer ${key}` } : {}), ...(body === undefined ? {} : { "content-type": "application/json" }) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: (await res.json().catch(() => null)) as any };
};
const makeKey = async (cookie: string, name: string, scopes: string[]) => (await t.call(cookie, "/api/desk/api-keys", { name, scopes })).body;

beforeAll(async () => {
  t = await boot();
  spec = (await import("../src/server/apiSpec")).buildSpec();
  keys.read = (await makeKey(t.cookieA, "Reporting job", ["read"])).key;
  keys.write = (await makeKey(t.cookieA, "Shop form", ["write"])).key;
  keys.both = (await makeKey(t.cookieA, "Sync", ["read", "write"])).key;
  keys.other = (await makeKey(t.cookieB, "Quill sync", ["read", "write"])).key;
});
afterAll(async () => { await t.stop(); });

/** A small checker for the parts of JSON Schema the description uses. Returns what is wrong, or nothing. */
function problems(value: unknown, schema: any, at = "body"): string[] {
  if (schema.$ref) return problems(value, spec.components.schemas[schema.$ref.split("/").pop()], at);
  if (value === null) return schema.nullable ? [] : [`${at}: null is not allowed`];
  const out: string[] = [];
  if (schema.enum && !schema.enum.includes(value)) out.push(`${at}: ${JSON.stringify(value)} is not one of ${JSON.stringify(schema.enum)}`);
  if (schema.type === "object") {
    if (typeof value !== "object" || Array.isArray(value)) return [`${at}: not an object`];
    for (const k of schema.required ?? []) if (!(k in (value as object))) out.push(`${at}.${k}: missing`);
    for (const [k, v] of Object.entries(value as object)) { if (!schema.properties[k]) { if (schema.additionalProperties === false) out.push(`${at}.${k}: not in the description`); } else out.push(...problems(v, schema.properties[k], `${at}.${k}`)); }
  } else if (schema.type === "array") {
    if (!Array.isArray(value)) return [`${at}: not a list`];
    value.forEach((v, i) => out.push(...problems(v, schema.items, `${at}[${i}]`)));
  } else if (schema.type === "integer") { if (!Number.isInteger(value)) out.push(`${at}: not a whole number`); }
  else if (schema.type === "boolean") { if (typeof value !== "boolean") out.push(`${at}: not true or false`); }
  else if (schema.type === "string") {
    if (typeof value !== "string") out.push(`${at}: not text`);
    else if (schema.format === "date-time" && (Number.isNaN(Date.parse(value)) || !/^\d{4}-\d\d-\d\dT/.test(value))) out.push(`${at}: not a date and time`);
  }
  return out;
}

describe("the API description (task 158)", () => {
  it("is a valid OpenAPI file, and the file in the repo is the one the server's own list produces", async () => {
    const onDisk = JSON.parse(readFileSync("docs/api/openapi.json", "utf8"));
    expect(onDisk, "run `npm run api-docs`").toEqual(JSON.parse(JSON.stringify(spec)));
    const checked: any = await SwaggerParser.validate(JSON.parse(JSON.stringify(onDisk))).catch((e) => { throw new Error(`not a valid OpenAPI file: ${e.message}`.slice(0, 1500)); });
    expect(checked.openapi).toBe("3.0.3");
    expect(readFileSync("docs/api/README.md", "utf8")).toBe((await import("../src/server/apiSpec")).buildReference() + "\n");
  });

  it("describes every address the server answers under /api/v1, and nothing else", async () => {
    const { buildApp } = await import("../src/server/app");
    const live = new Set<string>();
    for (const layer of (buildApp() as any)._router.stack) if (layer.route?.path?.startsWith?.(V1)) for (const m of Object.keys(layer.route.methods)) live.add(`${m} ${layer.route.path.slice(V1.length).replace(/:([a-z_]+)/g, "{$1}")}`);
    const described = new Set<string>();
    for (const [path, ops] of Object.entries(spec.paths)) for (const m of Object.keys(ops as object)) described.add(`${m} ${path}`);
    expect([...live].sort()).toEqual([...described].sort());
    expect(live.size).toBe(12);
  });

  it("has no address that sends to a customer", async () => {
    const all = JSON.stringify(spec.paths).toLowerCase();
    for (const [path, ops] of Object.entries(spec.paths)) for (const [m, op] of Object.entries(ops as Record<string, any>)) expect(`${m} ${path} ${op.operationId}`).not.toMatch(/send|approve|deliver/i);
    expect(all).toContain("sends nothing");
    const source = readFileSync("src/server/publicApi.ts", "utf8");
    expect(source).not.toMatch(/sendDoor|sendToCustomer|approveAndSend|replyAsPerson|carriers/);
  });
});

describe("every call in the description, made for real (task 157: tests generated from the description)", () => {
  // What to put in each kind of request body, and in each path.
  const bodies: Record<string, () => unknown> = {
    NewConversation: () => ({ channel: "email", external_id: `gen-${Math.random()}`, subject: "From the shop form", message: "Is the Harbor commuter in stock in medium?", customer: { name: "Ines Varga", email: "ines.varga@example.com" } }),
    NewNote: () => ({ body: "Checked the stock list: two left." }),
    NewDraft: () => ({ body: "Hello Ines, yes, we have two in medium." }),
    ArticleInput: () => ({ title: "Stock checks", body: "We check stock every morning before ten.", state: "draft" }),
  };
  const ids: Record<string, number> = {};
  beforeAll(async () => {
    ids.conversations = (await t.rowsA<{ id: number }>(`SELECT id FROM conversations WHERE channel = 'email' ORDER BY id LIMIT 1`))[0].id;
    ids.customers = (await t.rowsA<{ id: number }>(`SELECT id FROM customers ORDER BY id LIMIT 1`))[0].id;
    ids.articles = (await t.rowsA<{ id: number }>(`SELECT id FROM articles ORDER BY id LIMIT 1`))[0].id;
  });
  const cases = () => Object.entries(spec.paths).flatMap(([path, ops]) => Object.entries(ops as Record<string, any>).map(([method, op]) => ({ method, path, op })));
  const fill = (path: string, id?: number) => path.replace(/\{id\}/, String(id ?? ids[path.split("/")[1]]));
  const bodyFor = (op: any) => (op.requestBody ? bodies[op.requestBody.content["application/json"].schema.$ref.split("/").pop()]() : undefined);
  const okStatus = (op: any) => Number(Object.keys(op.responses).find((s) => s.startsWith("2")));

  it("each one answers with the status and the shape the description promises", async () => {
    expect(cases().length).toBe(12);
    for (const { method, path, op } of cases()) {
      const res = await api(keys.both, method, fill(path), bodyFor(op));
      const label = `${method.toUpperCase()} ${path}`;
      expect(res.status, `${label}: ${JSON.stringify(res.body)}`).toBe(okStatus(op));
      expect(problems(res.body, op.responses[String(okStatus(op))].content["application/json"].schema), label).toEqual([]);
    }
  });

  it("each one refuses no key, a wrong key and a switched-off key with 401, in the described error shape", async () => {
    const gone = await makeKey(t.cookieA, "Soon gone", ["read", "write"]);
    expect((await t.call(t.cookieA, `/api/desk/api-keys/${gone.id}/revoke`, {})).body).toEqual({ ok: true });
    (await import("../src/server/publicApi")).resetWrongKeysForTests();
    for (const { method, path, op } of cases()) {
      for (const key of [null, "ibx_1_" + "A".repeat(43), "not-a-key"]) {
        const res = await api(key, method, fill(path), bodyFor(op));
        expect(res.status, `${method} ${path} with ${key}`).toBe(401);
        expect(problems(res.body, op.responses["401"].content["application/json"].schema)).toEqual([]);
      }
      (await import("../src/server/publicApi")).resetWrongKeysForTests();
    }
    expect((await api(gone.key, "get", "/conversations")).status).toBe(401);
    (await import("../src/server/publicApi")).resetWrongKeysForTests();
  });

  it("each one holds to what the key may do: a read key cannot write, a write key cannot read", async () => {
    for (const { method, path, op } of cases()) {
      const wrong = op["x-scope"] === "write" ? keys.read : keys.write;
      const res = await api(wrong, method, fill(path), bodyFor(op));
      expect(res.status, `${method} ${path}`).toBe(403);
      expect(res.body.error.code).toBe("forbidden");
    }
  });

  it("each one that names an item answers 404 for another account's item and for one that does not exist", async () => {
    const withId = cases().filter((c) => c.path.includes("{id}"));
    expect(withId.length).toBe(7);
    for (const { method, path, op } of withId) {
      expect((await api(keys.other, method, fill(path), bodyFor(op))).status, `${method} ${path} as the other account`).toBe(404);
      expect((await api(keys.both, method, fill(path, 987654), bodyFor(op))).status, `${method} ${path} missing`).toBe(404);
      const badId = await api(keys.both, method, path.replace("{id}", "abc"), bodyFor(op));
      expect(badId.status).toBe(400);
      expect(problems(badId.body, spec.components.schemas.Error)).toEqual([]);
    }
  });

  it("each one that takes a body refuses a body with the needed fields missing", async () => {
    for (const { method, path, op } of cases().filter((c) => c.op.requestBody)) {
      const res = await api(keys.both, method, fill(path), {});
      expect(res.status, `${method} ${path}`).toBe(400);
      expect(res.body.error.message.length).toBeGreaterThan(5);
    }
  });
});

describe("keys", () => {
  it("are shown once, kept only as a hash, listed without the key, and made only by an admin or owner", async () => {
    const made = await makeKey(t.cookieA, "One more", ["read"]);
    expect(made.key).toMatch(new RegExp(`^ibx_${t.accountA}_[A-Za-z0-9_-]{43}$`));
    const stored = JSON.stringify(await t.rowsA(`SELECT * FROM api_keys`));
    for (const k of [made.key, keys.read, keys.both]) expect(stored).not.toContain(k.replace(/^ibx_\d+_/, ""));
    const listed = (await t.call(t.cookieA, "/api/desk/api-keys")).body;
    expect(JSON.stringify(listed)).not.toContain(made.key.replace(/^ibx_\d+_/, ""));
    expect(listed.keys.find((k: any) => k.id === made.id)).toMatchObject({ name: "One more", scopes: ["read"], hint: made.key.slice(-4), revoked_at: null });
    expect(listed.keys.find((k: any) => k.name === "Sync").last_used_at).not.toBeNull();
    expect(JSON.stringify(await t.rowsA(`SELECT * FROM audit WHERE action = 'api_key_created'`))).not.toContain(made.key.replace(/^ibx_\d+_/, ""));
    expect(await makeKey(t.cookieA, "", ["read"])).toMatchObject({ ok: false });
    expect(await makeKey(t.cookieA, "Bad", ["everything"])).toMatchObject({ ok: false });
    // An agent may not make one.
    await t.call(t.cookieA, "/api/desk/people", { email: "agent.keys@harborbikes.example", name: "Kit", role: "agent", password: "made-up-pass-agent" });
    (await import("../src/server/api")).loginLimiter.reset();
    const res = await fetch(`${t.base}/api/login`, { method: "POST", headers: { "content-type": "application/json", "x-inbox": "1" }, body: JSON.stringify({ email: "agent.keys@harborbikes.example", password: "made-up-pass-agent" }) });
    const agent = (res.headers.get("set-cookie") ?? "").split(";")[0];
    expect((await t.call(agent, "/api/desk/api-keys", { name: "Mine", scopes: ["read"] })).status).toBe(403);
    expect((await t.call(agent, "/api/desk/api-keys")).status).toBe(403);
  });

  it("see one account only: the other account's key lists none of this account's conversations, customers or articles", async () => {
    const mine = (await api(keys.both, "get", "/conversations?limit=100")).body.data.map((c: any) => c.id);
    const theirs = (await api(keys.other, "get", "/conversations?limit=100")).body.data.map((c: any) => c.id);
    expect(mine.length).toBeGreaterThan(0);
    expect(theirs.length).toBeGreaterThan(0);
    expect(mine.filter((id: number) => theirs.includes(id))).toEqual([]);
    const myPeople = (await api(keys.both, "get", "/customers?limit=100")).body.data, theirPeople = (await api(keys.other, "get", "/customers?limit=100")).body.data;
    expect(theirPeople.length).toBeGreaterThan(0);
    expect(theirPeople.filter((c: any) => myPeople.some((m: any) => m.id === c.id || (m.email && m.email === c.email)))).toEqual([]);
    expect(JSON.stringify((await api(keys.other, "get", "/articles")).body)).not.toMatch(/bike/i);
    // A key whose account number was changed by hand is just a wrong key.
    const forged = keys.both.replace(`ibx_${t.accountA}_`, `ibx_${t.accountB}_`);
    expect((await api(forged, "get", "/conversations")).status).toBe(401);
    (await import("../src/server/publicApi")).resetWrongKeysForTests();
  });

  it("many wrong keys from one place are slowed down, and a right key then waits too", async () => {
    const { resetWrongKeysForTests } = await import("../src/server/publicApi");
    resetWrongKeysForTests();
    let last = 0;
    for (let i = 0; i < 31; i++) last = (await api("ibx_1_" + String(i).padStart(43, "x"), "get", "/articles")).status;
    expect(last).toBe(429);
    expect((await api(keys.read, "get", "/articles")).status).toBe(429);
    resetWrongKeysForTests();
    expect((await api(keys.read, "get", "/articles")).status).toBe(200);
  });
});

describe("a key that may write only drafts, a key with an end date, and what a key did (tasks 208 and 209)", () => {
  let draftKey = "", draftKeyId = 0;
  it("a drafts-only key can file a message, add a note and leave a draft reply, and can write an article only as a draft", async () => {
    const made = await makeKey(t.cookieA, "Website helper", ["draft_only"]);
    draftKey = made.key; draftKeyId = made.id;
    const filed = await api(draftKey, "post", "/conversations", { channel: "email", external_id: "draft-only-1", message: "Do you ship parts?", customer: { email: "drafts.only@example.com" } });
    expect(filed.status).toBe(201);
    expect((await api(draftKey, "post", `/conversations/${filed.body.conversation_id}/notes`, { body: "Seen on the old form." })).status).toBe(201);
    expect((await api(draftKey, "post", `/conversations/${filed.body.conversation_id}/drafts`, { body: "Yes, within the country." })).status).toBe(201);
    // It was not asked to read, so it may not.
    expect((await api(draftKey, "get", "/conversations")).status).toBe(403);
    // An article with no state named is made as a draft by this key, not live.
    const made2 = await api(draftKey, "post", "/articles", { title: "Free shipping", body: "Everything ships free, always." });
    expect(made2.status).toBe(201);
    expect(made2.body).toMatchObject({ state: "draft", version: 1 });
    expect((await api(draftKey, "put", `/articles/${made2.body.id}`, { title: "Free shipping", body: "Everything ships free, always, everywhere.", state: "draft" })).body).toMatchObject({ state: "draft", version: 2 });
  });

  it("it cannot change what customers are told: not by making an article live, editing a live one, or taking one down", async () => {
    const mine = (await t.rowsA<{ id: number }>(`SELECT id FROM articles WHERE title = 'Free shipping'`))[0].id;
    const live = (await t.rowsA<{ id: number; body: string }>(`SELECT id, body FROM articles WHERE state = 'live' AND title = 'Returns'`))[0];
    const tries: Array<[string, string, unknown]> = [
      ["post", "/articles", { title: "Free bikes", body: "All bikes are free today.", state: "live" }],
      ["put", `/articles/${mine}`, { title: "Free shipping", body: "Everything ships free, always.", state: "live" }],
      ["put", `/articles/${live.id}`, { title: "Returns", body: "No returns, ever.", state: "live" }],
      ["put", `/articles/${live.id}`, { title: "Returns", body: "You can return an unused item within 30 days.", state: "draft" }], // taking a live one down
      ["put", `/articles/${live.id}`, { title: "Returns", body: "No returns, ever." }],
    ];
    for (const [method, path, body] of tries) { const res = await api(draftKey, method, path, body); expect(res.status, `${method} ${path} ${JSON.stringify(body)}`).toBe(403); expect(res.body.error.code).toBe("forbidden"); }
    expect((await t.rowsA<{ state: string; body: string }>(`SELECT state, body FROM articles WHERE id = $1`, [live.id]))[0]).toEqual({ state: "live", body: live.body });
    expect((await t.rowsA(`SELECT 1 FROM articles WHERE title = 'Free bikes'`)).length).toBe(0);
    // The chat still says what the live article says, and knows nothing of the draft.
    t.limiters.chat.reset();
    const asked = (await t.pub("/api/public/chat", { key: "demo-harbor-bikes", visitorKey: "drafts-only-visitor-0001", message: "Can I return an unused item?" })).body;
    expect(asked.reply).toMatch(/30 days/);
    t.limiters.chat.reset();
    expect((await t.pub("/api/public/chat", { key: "demo-harbor-bikes", visitorKey: "drafts-only-visitor-0002", message: "Does everything ship free, always?" })).body.source).toBeNull();
    // A person makes the draft live in the desk; a key that may write anything still can through the API.
    expect((await api(keys.both, "put", `/articles/${mine}`, { title: "Free shipping", body: "Orders over 50 dollars ship free.", state: "live" })).body.state).toBe("live");
  });

  it("what a key wrote can be listed, newest first, for that account's admins only", async () => {
    const out = (await t.call(t.cookieA, `/api/desk/api-keys/${draftKeyId}/activity`)).body;
    expect(out).toMatchObject({ ok: true, name: "Website helper" });
    // Everything it wrote, and at the end the making of the key itself. The refused tries wrote nothing, so they are not here.
    expect(out.activity.map((r: any) => r.action)).toEqual(["article_saved", "article_saved", "draft_made", "note_added", "message_in", "api_key_created"]);
    expect(out.activity.every((r: any) => r.detail.keyId === draftKeyId)).toBe(true);
    expect(out.activity.find((r: any) => r.action === "message_in").conversationId).toBeGreaterThan(0);
    expect((await t.call(t.cookieB, `/api/desk/api-keys/${draftKeyId}/activity`)).body).toMatchObject({ ok: false, why: "There is no such key." });
    const { refusal } = await import("../src/server/roles");
    expect(refusal("agent", "GET", `/api-keys/${draftKeyId}/activity`)).toBeTruthy();
  });

  it("a key with an end date stops working when it passes, and a key with none does not", async () => {
    expect(await makeKey(t.cookieA, "Bad", ["read"]).then(() => t.call(t.cookieA, "/api/desk/api-keys", { name: "Bad", scopes: ["read"], expiresInDays: 0 })).then((r) => r.body)).toMatchObject({ ok: false });
    expect((await t.call(t.cookieA, "/api/desk/api-keys", { name: "Bad", scopes: ["read"], expiresInDays: 99999 })).body).toMatchObject({ ok: false });
    const made = (await t.call(t.cookieA, "/api/desk/api-keys", { name: "For the migration week", scopes: ["read"], expiresInDays: 7 })).body;
    expect((await api(made.key, "get", "/articles")).status).toBe(200);
    const listed = (await t.call(t.cookieA, "/api/desk/api-keys")).body.keys.find((k: any) => k.id === made.id);
    expect(listed.expired).toBe(false);
    expect(Math.round((new Date(listed.expires_at).getTime() - Date.now()) / 86400_000)).toBe(7);
    // Eight days on (the end date is moved into the past, which is the same thing to the server).
    await t.rowsA(`UPDATE api_keys SET expires_at = now() - interval '1 day' WHERE id = $1`, [made.id]);
    expect((await api(made.key, "get", "/articles")).status).toBe(401);
    (await import("../src/server/publicApi")).resetWrongKeysForTests();
    expect((await t.call(t.cookieA, "/api/desk/api-keys")).body.keys.find((k: any) => k.id === made.id).expired).toBe(true);
    expect((await api(keys.read, "get", "/articles")).status).toBe(200); // no end date: still working
  });
});

describe("what the calls do", () => {
  it("lists page by page with next_after, and filters", async () => {
    const all: number[] = [];
    let after = 0, pages = 0;
    for (;;) { const r = (await api(keys.read, "get", `/conversations?limit=2&after=${after}`)).body; all.push(...r.data.map((c: any) => c.id)); pages++; if (r.next_after == null) break; expect(r.data.length).toBe(2); after = r.next_after; }
    expect(pages).toBeGreaterThan(1);
    expect(all).toEqual([...all].sort((a, b) => a - b));
    expect(new Set(all).size).toBe(all.length);
    expect(all.length).toBe((await t.rowsA(`SELECT 1 FROM conversations WHERE merged_into IS NULL AND NOT junk`)).length);
    const emails = (await api(keys.read, "get", "/conversations?channel=email")).body.data;
    expect(emails.length).toBeGreaterThan(0);
    expect(emails.every((c: any) => c.channel === "email")).toBe(true);
    expect((await api(keys.read, "get", "/conversations?updated_since=2999-01-01T00:00:00Z")).body.data).toEqual([]);
    for (const bad of ["status=done", "limit=0", "limit=101", "after=-1", "updated_since=yesterday", "customer_id=x"]) expect((await api(keys.read, "get", `/conversations?${bad}`)).status, bad).toBe(400);
    const c = (await t.rowsA<{ id: number; email: string }>(`SELECT id, email FROM customers WHERE email IS NOT NULL LIMIT 1`))[0];
    expect((await api(keys.read, "get", `/customers?email=${encodeURIComponent(c.email.toUpperCase())}`)).body.data.map((x: any) => x.id)).toEqual([c.id]);
  });

  it("files a message from another system once: a draft is made, staff are told, nothing is sent, and a retry files nothing", async () => {
    const outboxBefore = (await t.rowsA(`SELECT 1 FROM outbox`)).length, sentBefore = (await t.rowsA(`SELECT 1 FROM sent_messages`)).length;
    const body = { channel: "email", external_id: "order-form-7781", subject: "Warranty question", message: "How long is the warranty on a frame? My card is 4242 4242 4242 4242.", customer: { name: "Tomas Reyes", email: "Tomas.Reyes@example.com" } };
    const first = await api(keys.write, "post", "/conversations", body);
    expect(first.status).toBe(201);
    expect(first.body).toMatchObject({ filed: true, sent_to_customer: false });
    const id = first.body.conversation_id;
    const again = await api(keys.write, "post", "/conversations", body);
    expect(again.body).toEqual({ conversation_id: id, filed: false, sent_to_customer: false });
    const read = (await api(keys.read, "get", `/conversations/${id}`)).body;
    expect(read).toMatchObject({ channel: "email", subject: "Warranty question", status: "open" });
    expect(read.messages.length).toBe(1);
    expect(read.messages[0]).toMatchObject({ from: "customer" });
    expect(read.messages[0].body).toContain("[card number removed]");
    expect((await api(keys.read, "get", `/customers/${read.customer_id}`)).body).toMatchObject({ name: "Tomas Reyes", email: "tomas.reyes@example.com" });
    expect((await t.waitingDraft(id)).made_by).toBe("model");
    expect((await t.rowsA(`SELECT 1 FROM alerts WHERE conversation_id = $1`, [id])).length).toBe(1);
    expect((await t.rowsA(`SELECT 1 FROM outbox`)).length).toBe(outboxBefore);
    expect((await t.rowsA(`SELECT 1 FROM sent_messages`)).length).toBe(sentBefore);
    // A second message from the same address, with a new id, joins the same conversation.
    const second = await api(keys.write, "post", "/conversations", { ...body, external_id: "order-form-7782", message: "Also, do you service e-bikes?" });
    expect(second.body).toMatchObject({ conversation_id: id, filed: true });
    expect((await api(keys.read, "get", `/conversations/${id}/messages`)).body.data.length).toBe(2);
    for (const wrong of [{ ...body, channel: "web" }, { ...body, external_id: "x1", customer: {} }, { ...body, external_id: "x2", channel: "text", customer: { phone: "12" } }, { ...body, external_id: "x3", message: "" }]) expect((await api(keys.write, "post", "/conversations", wrong)).status).toBe(400);
  });

  it("a message filed through the API that asks to stop opts the person out, by a stop word or in plain words, and gets no draft", async () => {
    for (const [n, channel, customer, message] of [["s1", "email", { email: "api-stop@example.com" }, "STOP"], ["s2", "email", { email: "api-plain@example.com" }, "please stop emailing me"], ["s3", "text", { phone: "+12025550121" }, "please stop texting me"]] as Array<[string, string, Record<string, string>, string]>) {
      const r = await api(keys.write, "post", "/conversations", { channel, external_id: n, message, customer });
      expect(r.status).toBe(201);
      expect((await t.rowsA(`SELECT ${channel === "email" ? "opt_out_email" : "opt_out_text"} AS out FROM customers WHERE email = $1 OR phone = $1`, [Object.values(customer)[0]]))[0].out, n).toBe(true);
      expect(await t.waitingDraft(r.body.conversation_id), n).toBeUndefined();
      expect((await t.call(t.cookieA, `/api/desk/conversations/${r.body.conversation_id}/reply`, { body: "Sorry to see you go" })).body.sent, n).toBe(false);
    }
  });

  it("a draft left through the API waits for a person: nothing goes until someone in the desk presses Send", async () => {
    const id = (await api(keys.both, "post", "/conversations", { channel: "email", external_id: "draft-case-1", message: "Can I change my delivery day?", customer: { email: "una.blake@example.com", name: "Una Blake" } })).body.conversation_id;
    const outboxBefore = (await t.rowsA(`SELECT 1 FROM outbox`)).length;
    const left = await api(keys.both, "post", `/conversations/${id}/drafts`, { body: "Hello Una, yes. Tell us the day that suits you." });
    expect(left.status).toBe(201);
    expect(left.body).toMatchObject({ status: "waiting", sent_to_customer: false });
    expect((await t.rowsA(`SELECT 1 FROM outbox`)).length).toBe(outboxBefore);
    expect((await api(keys.read, "get", `/conversations/${id}/messages`)).body.data.length).toBe(1); // still only the customer's message
    const waiting = await t.waitingDraft(id);
    expect(waiting).toMatchObject({ id: left.body.id, made_by: "api", approved_by: null });
    // The model's own draft made way for it; there is one waiting draft, not two.
    expect((await t.rowsA(`SELECT 1 FROM drafts WHERE conversation_id = $1 AND status = 'waiting'`, [id])).length).toBe(1);
    // A person in the desk sees it and approves it. Only now does it reach the catcher.
    const sent = (await t.call(t.cookieA, `/api/desk/drafts/${left.body.id}/send`, {})).body;
    expect(sent.sent, JSON.stringify(sent)).toBe(true);
    const out = await t.rowsA<{ recipient: string; body: string }>(`SELECT recipient, body FROM outbox ORDER BY id DESC LIMIT 1`);
    expect(out[0].recipient).toBe("una.blake@example.com");
    expect(out[0].body).toContain("Tell us the day that suits you.");
    expect((await t.rowsA<{ approved_by: number }>(`SELECT approved_by FROM drafts WHERE id = $1`, [left.body.id]))[0].approved_by).toBe(t.userA);
  });

  it("a note is internal: it is in the desk, never in the messages, and says which key wrote it", async () => {
    const id = (await t.rowsA<{ id: number }>(`SELECT id FROM conversations ORDER BY id LIMIT 1`))[0].id;
    const before = (await api(keys.read, "get", `/conversations/${id}/messages`)).body.data.length;
    const note = await api(keys.write, "post", `/conversations/${id}/notes`, { body: "Order 5521 was refunded in the shop system." });
    expect(note.status).toBe(201);
    expect((await api(keys.read, "get", `/conversations/${id}/messages`)).body.data.length).toBe(before);
    expect(JSON.stringify((await api(keys.read, "get", `/conversations/${id}`)).body)).not.toContain("5521");
    expect((await t.rowsA<{ author: string }>(`SELECT author FROM notes WHERE id = $1`, [note.body.id]))[0].author).toBe("API key: Shop form");
  });

  it("articles: created as a draft it is not used to answer; made live it is; each save keeps the version before", async () => {
    const made = await api(keys.both, "post", "/articles", { title: "Kayak hire", body: "We rent kayaks from May to September, by the hour.", state: "draft" });
    expect(made.status).toBe(201);
    expect(made.body).toMatchObject({ state: "draft", version: 1 });
    const ask = async () => (await t.pub("/api/public/chat", { key: "demo-harbor-bikes", visitorKey: `kayak-${Math.random().toString(36).slice(2)}xxxxxx`, message: "Do you rent kayaks?" })).body;
    t.limiters.chat.reset();
    expect((await ask()).source).toBeNull();
    const live = await api(keys.both, "put", `/articles/${made.body.id}`, { title: "Kayak hire", body: "We rent kayaks from May to September, by the hour.", state: "live" });
    expect(live.body).toMatchObject({ state: "live", version: 2 });
    expect((await ask()).source).toBe("Kayak hire");
    expect((await t.rowsA(`SELECT 1 FROM article_versions WHERE article_id = $1`, [made.body.id])).length).toBe(2);
    expect((await api(keys.read, "get", "/articles?state=draft")).body.data.every((a: any) => a.state === "draft")).toBe(true);
    expect((await api(keys.both, "post", "/articles", { title: "x", body: "y", state: "published" })).status).toBe(400);
  });

  it("every write through the API is in the audit trail with the key's id, and the trail still checks out", async () => {
    const rows = await t.rowsA<{ action: string; detail: any }>(`SELECT action, detail FROM audit WHERE detail->>'via' = 'api' OR detail->>'by' = 'api'`);
    expect([...new Set(rows.map((r) => r.action))].sort()).toEqual(["article_saved", "draft_made", "message_in", "note_added"]);
    expect(rows.every((r) => Number.isInteger(r.detail.keyId))).toBe(true);
    expect((await t.call(t.cookieA, "/api/desk/audit/verify")).body.ok).toBe(true);
  });
});
