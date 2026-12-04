/** Rules about who gets in (people, API keys, message providers) that no other test would miss if they broke. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { boot, type Booted } from "./helper";

let t: Booted;
beforeAll(async () => { t = await boot(); });
afterAll(async () => { await t.stop(); });
const post = (path: string, body: unknown) => t.call(t.cookieA, path, body).then((r) => r.body);
const api = async (key: string, method: string, path: string, body?: unknown) => {
  const res = await fetch(`${t.base}/api/v1${path}`, { method, headers: { authorization: `Bearer ${key}`, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: (await res.json()) as any };
};

describe("people", () => {
  it("a session that ended when a person was switched off does not come back when they are switched on again", async () => {
    const who = { email: "back-again@harborbikes.example", password: "made-up-pass-back" };
    const { id } = await post("/api/desk/people", { ...who, name: "Back", role: "agent" });
    const res = await fetch(`${t.base}/api/login`, { method: "POST", headers: { "content-type": "application/json", "x-inbox": "1" }, body: JSON.stringify(who) });
    const cookie = (res.headers.get("set-cookie") ?? "").split(";")[0];
    expect((await t.call(cookie, "/api/desk/conversations")).status).toBe(200);
    await post(`/api/desk/people/${id}`, { active: false });
    await post(`/api/desk/people/${id}`, { active: true });
    expect((await t.call(cookie, "/api/desk/conversations")).status).toBe(401);
  });
});

describe("the public API", () => {
  it("STOP counts even when nothing can read the message", async () => {
    const { key } = await post("/api/desk/api-keys", { name: "Form", scopes: ["write"] });
    delete process.env.INBOX_READER;
    try { expect((await api(key, "POST", "/conversations", { channel: "email", external_id: "stop-unread", message: "STOP", customer: { email: "stop-unread@example.com" } })).status).toBe(201); } finally { process.env.INBOX_READER = "stand-in"; }
    expect((await t.rowsA(`SELECT opt_out_email FROM customers WHERE email = 'stop-unread@example.com'`))[0].opt_out_email).toBe(true);
  });

  it("leaves junk and merged-away conversations out of the list", async () => {
    const { key } = await post("/api/desk/api-keys", { name: "List", scopes: ["read"] });
    const [junk, merged, kept] = await Promise.all(["l-junk", "l-merged", "l-kept"].map(async (n) => (await t.mailIn({ from: `${n}@example.com`, text: "Hello" })).body.conversationId as number));
    await t.rowsA(`UPDATE conversations SET junk = true WHERE id = $1`, [junk]);
    await t.rowsA(`UPDATE conversations SET merged_into = $2 WHERE id = $1`, [merged, kept]);
    const ids = (await api(key, "GET", "/conversations?limit=100")).body.data.map((c: any) => c.id);
    expect([ids.includes(junk), ids.includes(merged), ids.includes(kept)]).toEqual([false, false, true]);
  });

  it("a key that has used up its minute waits, and another key does not", async () => {
    const { apiLimiters } = await import("../src/server/publicApi");
    const busy = await post("/api/desk/api-keys", { name: "Busy", scopes: ["read"] }), other = await post("/api/desk/api-keys", { name: "Other", scopes: ["read"] });
    for (let i = 0; i < 300; i++) apiLimiters.perKey.allow(String(busy.id), t.accountA);
    expect((await api(busy.key, "GET", "/articles")).status).toBe(429);
    expect((await api(other.key, "GET", "/articles")).status).toBe(200);
  });
});

describe("message providers", () => {
  it("WhatsApp: with no secret set nothing is trusted, and with no check word set no address check is answered", async () => {
    const { whatsappChannel } = await import("../src/server/channels");
    delete process.env.WHATSAPP_APP_SECRET; delete process.env.WHATSAPP_VERIFY_TOKEN;
    const req = { url: "", method: "POST", headers: {}, rawBody: Buffer.from("{}"), body: {}, query: { "hub.mode": "subscribe", "hub.verify_token": "", "hub.challenge": "1" } };
    expect(whatsappChannel.verify(req).ok).toBe(false);
    expect(whatsappChannel.challenge!(req)).toBeNull();
  });

  it("a provider's clear refusal may be tried again; a failure on its side may have gone, so it may not", async () => {
    const { textChannel, whatsappChannel } = await import("../src/server/channels");
    let status = 400;
    const server = http.createServer((_req, res) => { res.statusCode = status; res.setHeader("content-type", "application/json"); res.end("{}"); });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
    process.env.TWILIO_API_BASE = process.env.WHATSAPP_API_BASE = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      for (const [s, refusal] of [[400, true], [503, false]] as const) {
        status = s;
        for (const ch of [textChannel, whatsappChannel]) expect(await ch.send({ to: "+12025550123", from: "+12025550100", body: "Hi" }), `${ch.name} ${s}`).toMatchObject({ ok: false, refusal });
      }
    } finally { delete process.env.TWILIO_API_BASE; delete process.env.WHATSAPP_API_BASE; await new Promise((r) => server.close(r)); }
  });
});
