import { afterAll, beforeAll, describe, expect, it } from "vitest";
import crypto from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { readFileSync } from "node:fs";
import { boot, type Booted } from "./helper";

const FILE = "examples/custom-channel/postbox-channel.mjs", SECRET = "made-up-postbox-secret";
let t: Booted;
let provider: http.Server;
const got: Array<{ path: string; auth: string; body: any }> = [];
let answer: { status: number; body: unknown } = { status: 200, body: { id: "pb-1" } };
const post = (path: string, body: unknown) => t.call(t.cookieA, path, body).then((r) => r.body);
const conv = async (handle: string) => (await t.rowsA<any>(`SELECT * FROM conversations WHERE channel = 'postbox' AND visitor_key = $1`, [handle]))[0];
const hook = async (events: unknown[], signature?: string | false) => {
  const raw = JSON.stringify({ events });
  const res = await fetch(`${t.base}/api/inbound/channel/postbox`, { method: "POST", headers: { "content-type": "application/json", ...(signature === false ? {} : { "x-postbox-signature": signature ?? crypto.createHmac("sha256", SECRET).update(raw).digest("hex") }) }, body: raw });
  return { status: res.status, text: await res.text() };
};
const message = (from: string, text: string, id: string, extra: Record<string, unknown> = {}) => ({ kind: "message", to: "@harborbikes", from, text, id, ...extra });

beforeAll(async () => {
  t = await boot();
  provider = http.createServer((req, res) => { let raw = ""; req.on("data", (c) => { raw += c; }); req.on("end", () => { got.push({ path: req.url ?? "", auth: String(req.headers.authorization ?? ""), body: JSON.parse(raw || "{}") }); res.statusCode = answer.status; res.setHeader("content-type", "application/json"); res.end(JSON.stringify(answer.body)); }); });
  await new Promise<void>((r) => provider.listen(0, "127.0.0.1", () => r()));
  process.env.POSTBOX_API_BASE = `http://127.0.0.1:${(provider.address() as AddressInfo).port}`;
});
afterAll(async () => {
  for (const k of ["POSTBOX_SECRET", "POSTBOX_TOKEN", "POSTBOX_API_BASE", "INBOX_LIVE_SEND"]) delete process.env[k];
  (await import("../src/server/channels")).unregisterChannel("postbox");
  await new Promise((r) => provider.close(() => r(null))); await t.stop();
});

describe("example: a custom channel in under 100 lines (task 170)", () => {
  it("is under 100 lines, and loads the way the server loads any plug-in", async () => {
    expect(readFileSync(FILE, "utf8").trimEnd().split("\n").length).toBeLessThan(100);
    const { loadPlugins } = await import("../src/server/plugins");
    expect(await loadPlugins(FILE)).toEqual([`postbox (from ${FILE})`]);
    expect(await loadPlugins("")).toEqual([]);
    await expect(loadPlugins("examples/custom-channel/no-such-file.mjs")).rejects.toThrow(/could not be loaded/);
    await expect(loadPlugins("examples/custom-channel/README.md")).rejects.toThrow(/could not be loaded|no default export/);
    const { channelByName } = await import("../src/server/channels");
    expect(channelByName("postbox")).toMatchObject({ label: "Postbox", addressKind: "handle", replyWindowHours: 48 });
    expect((await post("/api/desk/channels/postbox/line", { line: "@HarborBikes" })).ok).toBe(true);
  });

  it("with no secret set, every request is refused; with it, only a correctly signed one is read", async () => {
    expect((await hook([message("@early", "hello", "e-1")])).status).toBe(403);
    process.env.POSTBOX_SECRET = SECRET;
    expect((await hook([message("@mallory", "let me in", "m-1")], false)).status).toBe(403);
    expect((await hook([message("@mallory", "let me in", "m-2")], "0".repeat(64))).status).toBe(403);
    expect((await hook([message("@mallory", "let me in", "m-3")], crypto.createHmac("sha256", "wrong").update("x").digest("hex"))).status).toBe(403);
    expect((await t.rowsA(`SELECT 1 FROM conversations WHERE channel = 'postbox'`)).length).toBe(0);
    const ok = await hook([message("@Rider_Jo", "Can I return an unused item?", "j-1", { from_name: "Jo Rider" })]);
    expect(ok).toEqual({ status: 200, text: '{"received":true}' });
    const c = await conv("@rider_jo");
    expect(c).toMatchObject({ channel: "postbox", visitor_name: "Jo Rider" });
    expect((await t.waitingDraft(c.id)).body).toContain("30 days");
    expect(got).toEqual([]); // nothing was sent to the service: a draft is not a send
  });

  it("an approved reply goes to the catcher by default, and to the service once when live keys are set, however often Send is pressed", async () => {
    const c = await conv("@rider_jo"), d = await t.waitingDraft(c.id);
    expect(await post(`/api/desk/drafts/${d.id}/send`, {})).toMatchObject({ sent: true, carrier: "catcher" });
    expect(got).toEqual([]);
    await hook([message("@rider_jo", "How long is the warranty on a frame?", "j-2")]);
    const d2 = await t.waitingDraft(c.id);
    process.env.POSTBOX_TOKEN = "made-up-postbox-token"; process.env.INBOX_LIVE_SEND = "yes";
    try {
      const outs = await Promise.all([1, 2, 3, 4].map(() => post(`/api/desk/drafts/${d2.id}/send`, {})));
      expect(outs.filter((o) => o.sent).length).toBe(1);
      expect(outs.find((o) => o.sent)).toMatchObject({ carrier: "postbox" });
      expect(got.length).toBe(1);
      expect(got[0]).toMatchObject({ path: "/v1/messages", auth: "Bearer made-up-postbox-token", body: { from: "@harborbikes", to: "@rider_jo" } });
      expect(got[0].body.text).toMatch(/five year/i);
    } finally { delete process.env.INBOX_LIVE_SEND; }
  });

  it("a delivery report marks the message, and a stop request is honoured without the plug-in doing anything", async () => {
    await hook([{ kind: "receipt", to: "@harborbikes", message_id: "pb-1", state: "read" }]);
    expect((await t.rowsA<{ delivery: string }>(`SELECT delivery FROM messages WHERE provider_id = 'pb-1'`))[0].delivery).toBe("read");
    await hook([message("@rider_jo", "STOP", "j-3")]);
    const c = await conv("@rider_jo");
    const out = await post(`/api/desk/conversations/${c.id}/reply`, { body: "One more thing about your bike." });
    expect(out.sent).not.toBe(true);
    expect(JSON.stringify(out)).toMatch(/asked not to be/i);
    expect(got.length).toBe(1);
  });

  it("a reply after the service's 48-hour window is refused before the service is ever called", async () => {
    await hook([message("@slow_reply", "Do you ship parts?", "s-1")]);
    const c = await conv("@slow_reply");
    await t.rowsA(`UPDATE messages SET created_at = now() - interval '49 hours' WHERE conversation_id = $1 AND sender = 'customer'`, [c.id]);
    process.env.INBOX_LIVE_SEND = "yes";
    try {
      const out = await post(`/api/desk/conversations/${c.id}/reply`, { body: "Yes, we ship parts within the country." });
      expect(out.sent).not.toBe(true);
      expect(JSON.stringify(out)).toMatch(/48 hours/);
      expect(got.length).toBe(1);
    } finally { delete process.env.INBOX_LIVE_SEND; }
  });

  it("when the service says no for good, the reply is marked refused and not tried again", async () => {
    await hook([message("@blocked_me", "Do you ship parts?", "b-1")]);
    const c = await conv("@blocked_me"), d = await t.waitingDraft(c.id);
    answer = { status: 403, body: { error: "The recipient has blocked this sender" } };
    process.env.INBOX_LIVE_SEND = "yes";
    try {
      const out = await post(`/api/desk/drafts/${d.id}/send`, {});
      expect(out.sent).not.toBe(true);
      expect(JSON.stringify(out)).toMatch(/blocked this sender/);
    } finally { delete process.env.INBOX_LIVE_SEND; answer = { status: 200, body: { id: "pb-2" } }; }
  });
});
