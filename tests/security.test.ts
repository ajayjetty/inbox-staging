import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { boot, type Booted } from "./helper";

let t: Booted;
beforeAll(async () => { t = await boot(); });
afterAll(async () => { await t.stop(); });
const KEY = "demo-harbor-bikes";

// Each test here keeps a fix from docs/security/review.md in place.
describe("findings from the security review stay fixed (task 151)", () => {
  it("F1: no other site can put the desk or an API answer in a frame; the desk runs only its own scripts", async () => {
    for (const path of ["/", "/index.html", "/api/me", "/api/public/help?key=" + KEY, "/demo-site.html", "/app.js"]) {
      const res = await fetch(`${t.base}${path}`);
      expect(res.headers.get("x-frame-options"), path).toBe("DENY");
      expect(res.headers.get("content-security-policy"), path).toMatch(/frame-ancestors 'none'/);
      expect(res.headers.get("x-content-type-options"), path).toBe("nosniff");
    }
    const desk = (await fetch(`${t.base}/`)).headers.get("content-security-policy")!;
    expect(desk).toMatch(/script-src 'self';/);
    expect(desk).not.toMatch(/script-src[^;]*unsafe/);
    expect(desk).toMatch(/img-src 'self' data: blob:;/);
    // The desk page has no script written into it, so that rule costs nothing.
    const html = await (await fetch(`${t.base}/`)).text();
    expect(html.match(/<script(?![^>]*\bsrc=)/g)).toBeNull();
    expect(html).not.toMatch(/\son[a-z]+=/i);
    // The help page is the one page a business may frame inside its own site.
    expect((await fetch(`${t.base}/help.html`)).headers.get("x-frame-options")).toBeNull();
  });

  it("F2: a stranger cannot post a large body; staff uploads and inbound mail still can", async () => {
    const big = "x".repeat(300_000);
    for (const path of ["/api/public/chat", "/api/public/enquiry", "/api/login", "/api/sso/start"]) {
      const res = await fetch(`${t.base}${path}`, { method: "POST", headers: { "content-type": "application/json", "x-inbox": "1" }, body: JSON.stringify({ key: KEY, message: big, email: big }) });
      expect(res.status, path).toBe(413);
      expect(await res.json(), path).toEqual({ error: "That is too large." });
    }
    expect((await t.mailIn({ from: "big.mail@example.com", subject: "Long", text: "A long letter. " + "word ".repeat(80_000) })).status).toBe(200);
    expect((await t.call(t.cookieA, "/api/desk/articles", { title: "Long article", body: "Useful. " + "word ".repeat(60_000), live: false })).status).not.toBe(413);
  });

  it("F3: a broken body gets a plain answer with no file path or stack in it", async () => {
    for (const path of ["/api/public/chat", "/api/login", "/api/desk/retention", "/api/inbound/email"]) {
      const res = await fetch(`${t.base}${path}`, { method: "POST", headers: { "content-type": "application/json", "x-inbox": "1", cookie: t.cookieA }, body: '{"key": "demo' });
      const text = await res.text();
      expect(res.status, path).toBe(400);
      expect(JSON.parse(text), path).toEqual({ error: "That could not be read." });
      expect(text).not.toMatch(/node_modules|at \w+ \(|\.ts:|SyntaxError/);
    }
  });

  it("F4: reading a chat is limited, so visitor keys cannot be guessed at speed", async () => {
    const { LIMITS } = await import("../src/server/rateLimit");
    t.limiters.chatRead.reset();
    let refused = 0, served = 0;
    for (let i = 0; i < LIMITS.chatRead.perKey + 5; i++) { const res = await fetch(`${t.base}/api/public/chat?key=${KEY}&visitorKey=guessed-visitor-key-${String(i).padStart(6, "0")}`); if (res.status === 429) refused++; else served++; }
    expect(served).toBe(LIMITS.chatRead.perKey);
    expect(refused).toBe(5);
    t.limiters.chatRead.reset();
    // A guess that is wrong and a visitor with no messages look the same.
    expect((await t.pub(`/api/public/chat?key=${KEY}&visitorKey=nobody-has-this-key`)).body).toEqual({ messages: [] });
  });

  it("F5: sign-in does the same work for an unknown email as for a wrong password, and says the same thing", async () => {
    const { signIn } = await import("../src/server/auth");
    const time = async (email: string) => { const runs: number[] = []; for (let i = 0; i < 5; i++) { const a = performance.now(); expect(await signIn(email, "not-the-password")).toBeNull(); runs.push(performance.now() - a); } return runs.sort((x, y) => x - y)[2]; };
    const known = await time(t.DEMO.a.user.email), unknown = await time("nobody.at.all@example.com");
    expect(unknown).toBeGreaterThan(known * 0.4);
    const say = async (email: string) => { (await import("../src/server/api")).loginLimiter.reset(); const res = await fetch(`${t.base}/api/login`, { method: "POST", headers: { "content-type": "application/json", "x-inbox": "1" }, body: JSON.stringify({ email, password: "not-the-password" }) }); return [res.status, await res.text()]; };
    expect(await say("nobody.at.all@example.com")).toEqual(await say(t.DEMO.a.user.email));
  });

  it("F11: the caller's address comes from the connection unless told how many proxies stand in front, and then from exactly that many hops back", async () => {
    const { buildApp } = await import("../src/server/app");
    const seenBy = async (trust: string | undefined, forwarded: string) => {
      if (trust === undefined) delete process.env.INBOX_TRUST_PROXY; else process.env.INBOX_TRUST_PROXY = trust;
      const app = buildApp((a) => a.get("/whoami-for-test", (req, res) => res.json({ ip: req.ip })));
      const server: any = await new Promise((r) => { const s = app.listen(0, "127.0.0.1", () => r(s)); });
      try { return (await (await fetch(`http://127.0.0.1:${server.address().port}/whoami-for-test`, { headers: { "x-forwarded-for": forwarded } })).json()).ip.replace("::ffff:", ""); }
      finally { await new Promise((r) => server.close(() => r(null))); delete process.env.INBOX_TRUST_PROXY; }
    };
    // No proxy named: a caller cannot pick its own address by sending the header.
    expect(await seenBy(undefined, "203.0.113.9")).toBe("127.0.0.1");
    expect(await seenBy("0", "203.0.113.9")).toBe("127.0.0.1");
    expect(await seenBy("lots", "203.0.113.9")).toBe("127.0.0.1");
    // One proxy: the address that proxy saw. A caller who adds an address of its own in front is not believed.
    expect(await seenBy("1", "203.0.113.9")).toBe("203.0.113.9");
    expect(await seenBy("1", "198.51.100.1, 203.0.113.9")).toBe("203.0.113.9");
    // Two proxies: one hop further back.
    expect(await seenBy("2", "198.51.100.1, 203.0.113.9")).toBe("198.51.100.1");
  });

  it("F9: a visitor key must be long and varied; a short or samey one is refused (task 205)", async () => {
    const { isVisitorKey } = await import("../src/server/conversations");
    for (const good of ["AbCdEfGhIjKlMnOpQrStUvWx", "visitor-hours-0000001", "a1b2c3d4e5f6g7h8", "x".repeat(10) + "abcdef"]) expect(isVisitorKey(good), good).toBe(true);
    for (const bad of ["short", "visitor-x-12345", "aaaaaaaaaaaaaaaaaaaa", "abababababababababab", "12345678", "a".repeat(65), "has a space in it 123", "idv_AbCdEfGhIjKlMnOpQrSt", 12345678901234567890, null, undefined]) expect(isVisitorKey(bad as any), String(bad)).toBe(false);
    const post = (visitorKey: string) => t.pub("/api/public/chat", { key: KEY, visitorKey, message: "hello" });
    expect((await post("visitor-x-12345")).status).toBe(400);
    expect((await post("aaaaaaaaaaaaaaaaaaaa")).status).toBe(400);
    expect((await t.pub(`/api/public/chat?key=${KEY}&visitorKey=shortkey1`)).status).toBe(404);
  });

  it("F10: a signed mail post carries its time; an old one, one with no time, and one whose time was changed are refused (task 206)", async () => {
    const { signBody, SIGNED_POST_MAX_AGE_MS } = await import("../src/server/emailAddress");
    const raw = JSON.stringify({ to: t.addressA, from: "replay.case@example.com", subject: "Once", text: "Do you ship parts?", messageId: "replay-1" });
    const post = (headers: Record<string, string>) => fetch(`${t.base}/api/inbound/email`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: raw }).then((r) => r.status);
    const now = Date.now(), old = now - SIGNED_POST_MAX_AGE_MS - 60_000, ahead = now + SIGNED_POST_MAX_AGE_MS + 60_000;
    // The old way, a signature over the body alone, is no longer accepted.
    const crypto = await import("node:crypto");
    expect(await post({ "x-inbox-signature": crypto.createHmac("sha256", "test-secret").update(raw).digest("hex") })).toBe(403);
    expect(await post({ "x-inbox-signature": signBody(raw, now) })).toBe(403); // no time sent
    expect(await post({ "x-inbox-time": String(old), "x-inbox-signature": signBody(raw, old) })).toBe(403); // rightly signed, but captured long ago
    expect(await post({ "x-inbox-time": String(ahead), "x-inbox-signature": signBody(raw, ahead) })).toBe(403);
    expect(await post({ "x-inbox-time": String(now), "x-inbox-signature": signBody(raw, old) })).toBe(403); // the time was changed after signing
    expect(await post({ "x-inbox-time": "soon", "x-inbox-signature": signBody(raw, now) })).toBe(403);
    expect((await t.rowsA(`SELECT 1 FROM conversations WHERE visitor_email = 'replay.case@example.com'`)).length).toBe(0);
    // A fresh one is taken, once: the same post again inside the five minutes is dropped by its message id.
    expect(await post({ "x-inbox-time": String(now), "x-inbox-signature": signBody(raw, now) })).toBe(200);
    await post({ "x-inbox-time": String(now), "x-inbox-signature": signBody(raw, now) });
    expect((await t.rowsA(`SELECT 1 FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE c.visitor_email = 'replay.case@example.com' AND m.sender = 'customer'`)).length).toBe(1);
  });

  it("every public address is one the review covers: a new one fails here until it is reviewed", async () => {
    const { buildApp } = await import("../src/server/app");
    const seen = new Set<string>();
    for (const layer of (buildApp() as any)._router.stack) if (layer.route && !String(layer.route.path).startsWith("/api/desk/")) for (const m of Object.keys(layer.route.methods)) seen.add(`${m === "_all" ? "ALL" : m.toUpperCase()} ${layer.route.path}`);
    const { readFileSync } = await import("node:fs");
    const review = readFileSync(new URL("../docs/security/review.md", import.meta.url), "utf8");
    const missing = [...seen].filter((r) => !review.includes("`" + r + "`"));
    expect(missing).toEqual([]);
    expect(seen.size).toBeGreaterThan(12);
  });
});

describe("the address called is the address checked", () => {
  it("a host that answers the check with a public address and the connection with a private one is refused, and nothing arrives", async () => {
    const http = await import("node:http");
    const { fromUrl, assertPublicUrl } = await import("../src/server/imports");
    const { publicFetch } = await import("../src/server/publicFetch");
    let hits = 0;
    const server = http.createServer((_q, r) => { hits++; r.setHeader("content-type", "text/plain"); r.end("inside"); });
    await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
    const port = (server.address() as { port: number }).port;
    let asked = 0;
    const changing = async () => (asked++ === 0 ? ["93.184.216.34"] : ["127.0.0.1"]);
    await expect(fromUrl(`http://docs.example.com:${port}/x`, { lookup: changing })).rejects.toThrow(/private network/);
    expect(asked).toBe(2);
    await expect(publicFetch(`http://127.0.0.1:${port}/`, { allowPrivate: false })).rejects.toThrow(/private network/);
    await expect(publicFetch(`http://[::1]:${port}/`, { allowPrivate: false })).rejects.toThrow(/private network/);
    await expect(publicFetch("file:///etc/hosts")).rejects.toThrow(/http and https/);
    await expect(assertPublicUrl(`http://127.0.0.1:${port}/`)).rejects.toThrow(/private network/);
    expect(hits).toBe(0);
    // Where private addresses are allowed, the same call goes through: the refusals above are the check, not a dead path.
    expect(await (await publicFetch(`http://docs.example.com:${port}/`, { allowPrivate: true, lookup: async () => ["127.0.0.1"] })).text()).toBe("inside");
    expect(hits).toBe(1);
    await new Promise((ok) => server.close(ok));
  });

  it("the outside system is checked on every call, not only when it is saved", async () => {
    const { httpConnector } = await import("../src/server/connector");
    const before = process.env.INBOX_TEST_PRIVATE_TARGETS;
    delete process.env.INBOX_TEST_PRIVATE_TARGETS;
    try { await expect(httpConnector("http://127.0.0.1:9", "s").lookupOrder("1")).rejects.toThrow(/private network/); }
    finally { if (before !== undefined) process.env.INBOX_TEST_PRIVATE_TARGETS = before; }
  });
});
