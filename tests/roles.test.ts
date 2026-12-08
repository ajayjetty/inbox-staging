import { afterAll, beforeAll, describe, expect, it } from "vitest";
import crypto from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { boot, type Booted } from "./helper";

process.env.INBOX_TEST_PRIVATE_TARGETS = "yes";
let t: Booted;
const cookies: Record<string, string> = {};
const ids: Record<string, number> = {};
const freshLimit = async () => (await import("../src/server/api")).loginLimiter.reset();
const login = async (email: string, password: string, code?: string) => { await freshLimit(); const res = await fetch(`${t.base}/api/login`, { method: "POST", headers: { "content-type": "application/json", "x-inbox": "1" }, body: JSON.stringify({ email, password, code }) }); return { status: res.status, cookie: (res.headers.get("set-cookie") ?? "").split(";")[0], body: (await res.json()) as any }; };
const post = (path: string, body: unknown, cookie = t.cookieA) => t.call(cookie, path, body).then((r) => r.body);
beforeAll(async () => {
  t = await boot();
  cookies.owner = t.cookieA;
  for (const [role, name] of [["admin", "Ada Admin"], ["agent", "Ari Agent"], ["read_only", "Rae Reader"]] as const) {
    const out = await post("/api/desk/people", { email: `${role}@harborbikes.example`, name, role, password: `made-up-pass-${role}` });
    ids[role] = out.id;
    cookies[role] = (await login(`${role}@harborbikes.example`, `made-up-pass-${role}`)).cookie;
  }
});
afterAll(async () => { delete process.env.INBOX_TEST_PRIVATE_TARGETS; await t.stop(); });

describe("roles and the rule table (task 141)", () => {
  it("every staff address the server has is covered by a line in the rule table", async () => {
    const { buildApp } = await import("../src/server/app");
    const { ruleFor } = await import("../src/server/roles");
    const routes: Array<[string, string]> = [];
    for (const layer of (buildApp() as any)._router.stack) if (layer.route?.path?.startsWith?.("/api/desk/")) for (const m of Object.keys(layer.route.methods)) routes.push([m.toUpperCase(), layer.route.path.slice("/api/desk".length).replace(/:id|:name/g, (x: string) => (x === ":id" ? "7" : "text"))]);
    expect(routes.length).toBeGreaterThan(90);
    const uncovered = routes.filter(([m, p]) => !ruleFor(m, p)).map(([m, p]) => `${m} ${p}`);
    expect(uncovered).toEqual([]);
  });

  it("an address with no line is refused for everyone, the owner included", async () => {
    const { refusal } = await import("../src/server/roles");
    expect(refusal("owner", "POST", "/something-new")).toBe("This is not allowed for anyone: the address has no rule.");
    expect((await t.call(cookies.owner, "/api/desk/something-new", {})).status).toBe(403);
    expect(refusal("owner", "DELETE", "/conversations/1")).toMatch(/no rule/);
  });

  // One row per kind of action: the address, and the lowest role that may use it.
  const MATRIX: Array<[string, "GET" | "POST", string, unknown, "read_only" | "agent" | "admin" | "owner"]> = [
    ["read the ticket list", "GET", "/api/desk/conversations", undefined, "read_only"],
    ["read a ticket", "GET", "/api/desk/conversations/1", undefined, "read_only"],
    ["read the knowledge base", "GET", "/api/desk/articles", undefined, "read_only"],
    ["read the reports", "GET", "/api/desk/reports", undefined, "read_only"],
    ["read customers", "GET", "/api/desk/customers", undefined, "read_only"],
    ["reply to a customer", "POST", "/api/desk/conversations/1/reply", { body: "" }, "agent"],
    ["send a draft", "POST", "/api/desk/drafts/999999/send", {}, "agent"],
    ["add an internal note", "POST", "/api/desk/conversations/1/notes", { body: "" }, "agent"],
    ["change a ticket's status", "POST", "/api/desk/conversations/1/status", { status: "nonsense" }, "agent"],
    ["propose an action", "POST", "/api/desk/conversations/1/actions", { action: "nonsense" }, "agent"],
    ["approve an action", "POST", "/api/desk/actions/999999/approve", {}, "agent"],
    ["mark a customer opted out", "POST", "/api/desk/customers/999999/opt-out", { note: "" }, "agent"],
    ["attach a filled form", "POST", "/api/desk/forms/999999/attach", {}, "agent"],
    ["save an article", "POST", "/api/desk/articles", { title: "", body: "" }, "admin"],
    ["change the AI's rules", "POST", "/api/desk/rules", { webChatMode: "answer" }, "admin"],
    ["change hours and targets", "POST", "/api/desk/settings", {}, "admin"],
    ["add a routing rule", "POST", "/api/desk/routing-rules", {}, "admin"],
    ["set an action limit", "POST", "/api/desk/action-limits", { action: "nonsense" }, "admin"],
    ["connect an order system", "POST", "/api/desk/connector", {}, "admin"],
    ["connect a mailbox", "POST", "/api/desk/mailboxes", {}, "admin"],
    ["see connected mailboxes", "GET", "/api/desk/mailboxes", undefined, "admin"],
    ["add a webhook", "POST", "/api/desk/webhooks", {}, "admin"],
    ["approve the acknowledgement", "POST", "/api/desk/acknowledgement", { text: null }, "admin"],
    ["read the audit trail", "GET", "/api/desk/audit", undefined, "admin"],
    ["export the event log", "GET", "/api/desk/export/events.csv", undefined, "admin"],
    ["see the people on the account", "GET", "/api/desk/people", undefined, "owner"],
    ["add a person", "POST", "/api/desk/people", {}, "owner"],
    ["change a person's role", "POST", "/api/desk/people/999999", { role: "agent" }, "owner"],
    ["set sign-in rules", "POST", "/api/desk/session-rules", { idleMinutes: 1 }, "owner"],
    ["set up single sign-on", "POST", "/api/desk/sso", {}, "owner"],
    ["set up their own two-step sign-in", "POST", "/api/desk/two-step/confirm", { code: "" }, "read_only"],
  ];
  const ORDER = ["read_only", "agent", "admin", "owner"] as const;
  for (const [what, method, path, body, needs] of MATRIX) it(`${what}: ${needs.replace("_", "-")} and above may, the rest are refused`, async () => {
    for (const role of ORDER) {
      const res = await fetch(`${t.base}${path}`, method === "GET" ? { headers: { cookie: cookies[role] } } : { method, headers: { cookie: cookies[role], "content-type": "application/json", "x-inbox": "1" }, body: JSON.stringify(body) });
      const allowed = ORDER.indexOf(role) >= ORDER.indexOf(needs);
      // Allowed means the request got past the role check (it may still be refused for its own reasons, like an empty body).
      if (allowed) expect(res.status, `${role} should get past the role check`).not.toBe(403);
      else { expect(res.status, `${role} should be refused`).toBe(403); expect(((await res.json()) as any).error).toMatch(/^Your role \(.+\) cannot .+\. It needs .+ or above\.$/); }
    }
  });

  it("an address written another way is the same address: letter case, a trailing slash or a number written differently does not get past the role", async () => {
    const customer = (await t.rowsA(`SELECT id FROM customers LIMIT 1`))[0].id;
    for (const path of ["/People", "/PEOPLE/", "/Audit", "/audit/Export", "/Export/events.csv", "/api-Keys", "/Mailboxes", "/Erasures", `/customers/${customer}/Export`, `/customers/${customer}.0/export`, `/customers/0x${customer.toString(16)}/export`, `/customers/%20${customer}/export`])
      for (const role of ["read_only", "agent"] as const) expect((await t.call(cookies[role], `/api/desk${path}`)).status, `${role} ${path}`).toBe(403);
    expect((await t.call(cookies.owner, "/api/desk/People")).status).toBe(200);
  });

  it("a read-only person can make nothing leave: every address that sends, approves or changes is refused", async () => {
    const id = (await t.mailIn({ from: "ro@example.com", text: "Can I return an unused item?" })).body.conversationId;
    const d = await t.waitingDraft(id);
    const before = (await t.rowsA(`SELECT count(*)::int n FROM outbox`))[0].n;
    for (const [path, body] of [[`/api/desk/drafts/${d.id}/send`, {}], [`/api/desk/conversations/${id}/reply`, { body: "Yes." }], [`/api/desk/conversations/${id}/actions`, { action: "refund", input: { order: "1", amount: 1, reason: "x" } }], [`/api/desk/forms/1/attach`, { conversationId: id }]] as Array<[string, unknown]>) expect((await t.call(cookies.read_only, path, body)).status, path).toBe(403);
    expect((await t.rowsA(`SELECT count(*)::int n FROM outbox`))[0].n).toBe(before);
    expect((await t.rowsA(`SELECT approved_by FROM drafts WHERE id = $1`, [d.id]))[0].approved_by).toBeNull();
    expect((await t.rowsA(`SELECT detail FROM audit WHERE action = 'refused_by_role' ORDER BY id DESC LIMIT 1`))[0].detail).toMatchObject({ role: "read_only", method: "POST" });
  });

  it("a changed role takes effect on the very next request, with no new sign-in", async () => {
    expect((await t.call(cookies.agent, "/api/desk/articles", { title: "By an agent", body: "x" })).status).toBe(403);
    expect((await post(`/api/desk/people/${ids.agent}`, { role: "admin" })).ok).toBe(true);
    expect((await t.call(cookies.agent, "/api/desk/articles", { title: "By a new admin", body: "x" })).status).toBe(200);
    await post(`/api/desk/people/${ids.agent}`, { role: "agent" });
    expect((await t.call(cookies.agent, "/api/desk/articles", { title: "Again", body: "x" })).status).toBe(403);
    expect((await t.rowsA(`SELECT detail FROM audit WHERE action = 'role_changed' ORDER BY id`)).map((r) => `${r.detail.from}>${r.detail.to}`)).toEqual(["agent>admin", "admin>agent"]);
  });
});

describe("people on an account", () => {
  it("an owner adds people; a weak password, a bad role or a used email is refused; one account never sees another's people", async () => {
    expect((await post("/api/desk/people", { email: "x@harborbikes.example", name: "X", role: "agent", password: "short" })).why).toMatch(/at least 10 characters/);
    expect((await post("/api/desk/people", { email: "x@harborbikes.example", name: "X", role: "god", password: "long-enough-password" })).why).toMatch(/Pick a role/);
    expect((await post("/api/desk/people", { email: "ADMIN@harborbikes.example", name: "Dup", role: "agent", password: "long-enough-password" })).why).toMatch(/already signs in with that email/);
    const mine = (await t.call(cookies.owner, "/api/desk/people")).body.people as Array<any>;
    expect(mine.map((p) => p.role).sort()).toEqual(["admin", "agent", "agent", "owner", "read_only"]);
    expect(JSON.stringify(mine)).not.toMatch(/password|hash|secret/i);
    const theirs = (await t.call(t.cookieB, "/api/desk/people")).body.people as Array<any>;
    expect(theirs.map((p) => p.email)).toEqual([t.DEMO.b.user.email]);
    expect((await post(`/api/desk/people/${ids.agent}`, { role: "owner" }, t.cookieB)).why).toBe("There is no such person on this account.");
    expect((await post(`/api/desk/people/${ids.agent}/sign-out`, {}, t.cookieB)).ok).toBe(false);
  });

  it("switching a person off ends their sessions at once and they cannot sign in; the last owner cannot be demoted or switched off", async () => {
    const made = await post("/api/desk/people", { email: "temp@harborbikes.example", name: "Temp", role: "agent", password: "made-up-pass-temp" });
    const c = (await login("temp@harborbikes.example", "made-up-pass-temp")).cookie;
    expect((await t.call(c, "/api/desk/conversations")).status).toBe(200);
    expect((await post(`/api/desk/people/${made.id}`, { active: false })).ok).toBe(true);
    expect((await t.call(c, "/api/desk/conversations")).status).toBe(401);
    expect((await login("temp@harborbikes.example", "made-up-pass-temp")).status).toBe(401);
    expect((await post(`/api/desk/people/${t.userA}`, { role: "admin" })).why).toMatch(/needs at least one owner/);
    expect((await post(`/api/desk/people/${t.userA}`, { active: false })).why).toMatch(/needs at least one owner/);
    await post(`/api/desk/people/${ids.admin}`, { role: "owner" });
    expect((await post(`/api/desk/people/${t.userA}`, { role: "admin" })).ok).toBe(true);
    const adminNow = (await login("admin@harborbikes.example", "made-up-pass-admin")).cookie;
    expect((await post(`/api/desk/people/${t.userA}`, { role: "owner" }, adminNow)).ok).toBe(true);
    await post(`/api/desk/people/${ids.admin}`, { role: "admin" });
  });
});

describe("two-step sign-in (task 143)", () => {
  it("makes the standard codes: the published test values for the standard's own secret", async () => {
    const { codeAt, base32, fromBase32, checkCode, stepOf } = await import("../src/server/totp");
    const secret = base32(Buffer.from("12345678901234567890"));
    // From the standard's own table (the six-digit ends of its eight-digit values).
    for (const [seconds, want] of [[59, "287082"], [1111111109, "081804"], [1111111111, "050471"], [1234567890, "005924"], [2000000000, "279037"]] as Array<[number, string]>) expect(codeAt(secret, Math.floor(seconds / 30)), String(seconds)).toBe(want);
    expect(fromBase32(secret).toString()).toBe("12345678901234567890");
    const now = 1_700_000_000_000, right = codeAt(secret, stepOf(now));
    expect(checkCode(secret, right, now)).toBe(stepOf(now));
    expect(checkCode(secret, codeAt(secret, stepOf(now) - 1), now)).toBe(stepOf(now) - 1);
    expect(checkCode(secret, codeAt(secret, stepOf(now) - 2), now)).toBeNull();
    expect(checkCode(secret, right, now, stepOf(now))).toBeNull();          // the same code a second time
    expect(checkCode(secret, "abcdef", now)).toBeNull(); expect(checkCode(secret, "", now)).toBeNull();
  });

  it("once switched on, a password alone does not sign in; the right code does; the same code does not work twice; a recovery code works once", async () => {
    const { codeAt, stepOf } = await import("../src/server/totp");
    const email = "read_only@harborbikes.example", pass = "made-up-pass-read_only";
    const start = await post("/api/desk/two-step/start", {}, cookies.read_only);
    expect(start.url).toMatch(/^otpauth:\/\/totp\/Inbox:read_only%40harborbikes\.example\?secret=[A-Z2-7]+&issuer=Inbox/);
    expect((await login(email, pass)).status).toBe(200);                    // not on until it is confirmed
    expect((await post("/api/desk/two-step/confirm", { code: "000000" }, cookies.read_only)).ok).toBe(false);
    const on = await post("/api/desk/two-step/confirm", { code: codeAt(start.secret, stepOf()) }, cookies.read_only);
    expect(on.ok).toBe(true); expect(on.recoveryCodes.length).toBe(8);
    const stored = (await (await import("../src/server/db")).sys((q) => q.query(`SELECT totp_secret_enc, recovery_hashes FROM users WHERE id = $1`, [ids.read_only]))).rows[0];
    expect(stored.totp_secret_enc).not.toContain(start.secret); expect(JSON.stringify(stored.recovery_hashes)).not.toContain(on.recoveryCodes[0]);

    const noCode = await login(email, pass);
    expect(noCode.status).toBe(401); expect(noCode.body).toMatchObject({ needCode: true }); expect(noCode.cookie).toBe("");
    expect((await login(email, pass, "123456")).body.error).toBe("That code is not right.");
    expect((await login(email, "wrong-password", codeAt(start.secret, stepOf() + 1))).body.needCode).toBeUndefined();   // a code does not replace the password
    const next = codeAt(start.secret, stepOf() + 1);
    expect((await login(email, pass, next)).status).toBe(200);
    expect((await login(email, pass, next)).status).toBe(401);                // replayed
    expect((await login(email, pass, on.recoveryCodes[0])).status).toBe(200);
    expect((await login(email, pass, on.recoveryCodes[0])).status).toBe(401);
    const isOn = async () => (await t.call(cookies.owner, "/api/desk/people")).body.people.find((p: any) => p.id === ids.read_only).two_step;
    expect(await isOn()).toBe(true);
    // Setting it up again cannot switch it off: that takes a code.
    const inside = (await login(email, pass, on.recoveryCodes[1])).cookie;
    expect((await post("/api/desk/two-step/start", {}, inside)).why).toMatch(/already on/);
    expect((await post("/api/desk/two-step/disable", { code: "000000" }, inside)).ok).toBe(false);
    expect(await isOn()).toBe(true);
  });
});

describe("session rules (task 149)", () => {
  it("knows which addresses are inside a list of networks", async () => {
    const { ipAllowed, cleanNetworks } = await import("../src/server/auth");
    expect(ipAllowed("198.51.100.7", [])).toBe(true);
    expect(ipAllowed("203.0.113.9", ["203.0.113.0/24"])).toBe(true); expect(ipAllowed("203.0.114.9", ["203.0.113.0/24"])).toBe(false);
    expect(ipAllowed("::ffff:203.0.113.9", ["203.0.113.9"])).toBe(true); expect(ipAllowed("203.0.113.9", ["203.0.113.8", "198.51.100.0/25"])).toBe(false);
    expect(ipAllowed("198.51.100.200", ["198.51.100.0/25"])).toBe(false); expect(ipAllowed("10.1.2.3", ["0.0.0.0/0"])).toBe(true); expect(ipAllowed("", ["203.0.113.0/24"])).toBe(false);
    expect(cleanNetworks(["203.0.113.0/24", "not-an-address", "203.0.113.7", "203.0.113.0/40", " ", "2001:db8::1"])).toEqual(["203.0.113.0/24", "203.0.113.7", "2001:db8::1"]);
  });

  it("the desk's own background requests do not count as use: an open tab does not keep an absent person signed in (found while building task 202)", async () => {
    const { sys } = await import("../src/server/db");
    const made = await login("agent@harborbikes.example", "made-up-pass-agent");
    const cookie = made.cookie, token = decodeURIComponent(cookie.split("=")[1]);
    const { default: nodeCrypto } = await import("node:crypto");
    const hash = nodeCrypto.createHash("sha256").update(token).digest("hex");
    const row = async () => (await sys((q) => q.query<{ last_seen_at: Date }>(`SELECT last_seen_at FROM sessions WHERE token_hash = $1`, [hash]))).rows[0];
    expect(await row(), "the test must know how session tokens are stored").toBeTruthy();
    const ago = async (minutes: number) => sys((q) => q.query(`UPDATE sessions SET last_seen_at = now() - ($2 || ' minutes')::interval WHERE token_hash = $1`, [hash, String(minutes)]));
    const background = (path: string) => fetch(`${t.base}${path}`, { headers: { cookie, "x-inbox-background": "1" } });
    expect((await post("/api/desk/session-rules", { idleMinutes: 30 })).ok).toBe(true);
    // 28 minutes without use. The desk's own refreshes are answered, and do not move the clock.
    await ago(28);
    for (let i = 0; i < 3; i++) expect((await background("/api/desk/conversations")).status).toBe(200);
    expect(Date.now() - new Date((await row()).last_seen_at).getTime()).toBeGreaterThan(27 * 60_000);
    // Asking how long is left does not move it either, and says about two minutes.
    const left = await (await background("/api/desk/session")).json();
    expect(left.idleMinutes).toBe(30);
    expect(left.endsInSeconds).toBeGreaterThan(60); expect(left.endsInSeconds).toBeLessThanOrEqual(120);
    expect(Date.now() - new Date((await row()).last_seen_at).getTime()).toBeGreaterThan(27 * 60_000);
    // "Stay signed in" is the person's own act: the clock starts again.
    const stay = (await t.call(cookie, "/api/desk/session/stay", {})).body;
    expect(stay.ok).toBe(true);
    expect(stay.endsInSeconds).toBeGreaterThan(29 * 60);
    // Left alone past the time, with only background refreshes: signed out, however many refreshes there were.
    await ago(31);
    expect((await background("/api/desk/conversations")).status).toBe(401);
    expect(await row()).toBeUndefined();
    expect((await t.call(cookie, "/api/me")).status).toBe(401);
    // A person's own request, by contrast, does keep a session going.
    const again = (await login("agent@harborbikes.example", "made-up-pass-agent")).cookie;
    const hash2 = nodeCrypto.createHash("sha256").update(decodeURIComponent(again.split("=")[1])).digest("hex");
    await sys((q) => q.query(`UPDATE sessions SET last_seen_at = now() - interval '28 minutes' WHERE token_hash = $1`, [hash2]));
    expect((await t.call(again, "/api/desk/conversations")).status).toBe(200);
    expect(Date.now() - new Date((await sys((q) => q.query<{ last_seen_at: Date }>(`SELECT last_seen_at FROM sessions WHERE token_hash = $1`, [hash2]))).rows[0].last_seen_at).getTime()).toBeLessThan(60_000);
    // With no idle time set, nothing is said about an end.
    expect((await post("/api/desk/session-rules", { idleMinutes: "" })).ok).toBe(true);
    expect(await (await fetch(`${t.base}/api/desk/session`, { headers: { cookie: again } })).json()).toEqual({ idleMinutes: null, endsInSeconds: null });
  });

  it("an idle session ends by itself; one in use stays; 'sign out everywhere' ends every session of that person only", async () => {
    const { sys } = await import("../src/server/db");
    expect((await post("/api/desk/session-rules", { idleMinutes: 2 })).why).toMatch(/between 5 minutes and 14 days/);
    expect((await post("/api/desk/session-rules", { idleMinutes: 30 })).ok).toBe(true);
    const a = (await login("agent@harborbikes.example", "made-up-pass-agent")).cookie, b = (await login("agent@harborbikes.example", "made-up-pass-agent")).cookie;
    expect((await t.call(a, "/api/desk/conversations")).status).toBe(200);
    await sys((q) => q.query(`UPDATE sessions SET last_seen_at = now() - interval '29 minutes' WHERE user_id = $1`, [ids.agent]));
    expect((await t.call(a, "/api/desk/conversations")).status).toBe(200);     // used again, so it is fresh
    await sys((q) => q.query(`UPDATE sessions SET last_seen_at = now() - interval '31 minutes' WHERE token_hash = (SELECT token_hash FROM sessions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1)`, [ids.agent]));
    expect((await t.call(b, "/api/desk/conversations")).status).toBe(401);
    expect((await t.call(a, "/api/desk/conversations")).status).toBe(200);
    const c = (await login("agent@harborbikes.example", "made-up-pass-agent")).cookie;
    expect((await post("/api/desk/sign-out-everywhere", {}, a)).ended).toBeGreaterThanOrEqual(2);
    for (const cookie of [a, c]) expect((await t.call(cookie, "/api/desk/conversations")).status).toBe(401);
    expect((await t.call(cookies.owner, "/api/desk/conversations")).status).toBe(200);
    cookies.agent = (await login("agent@harborbikes.example", "made-up-pass-agent")).cookie;
    await post("/api/desk/session-rules", {});
  });

  it("a network list that would shut out the person setting it is refused; with a list set, a session from outside it ends and sign-in from outside is refused", async () => {
    expect((await post("/api/desk/session-rules", { allowedNetworks: ["203.0.113.0/24"] })).why).toMatch(/do not include the one you are on now \(127\.0\.0\.1\)/);
    expect((await post("/api/desk/session-rules", { allowedNetworks: ["not a network"] })).why).toMatch(/A network is an address like/);
    expect((await post("/api/desk/session-rules", { allowedNetworks: ["127.0.0.0/8"] })).ok).toBe(true);
    expect((await t.call(cookies.agent, "/api/desk/conversations")).status).toBe(200);
    const { staffOf, signIn } = await import("../src/server/auth");
    const token = decodeURIComponent(cookies.agent.split("=")[1]);
    expect(await signIn("agent@harborbikes.example", "made-up-pass-agent", undefined, "198.51.100.7")).toEqual({ refused: "Sign-in is not allowed from this network." });
    expect(await staffOf(token, "198.51.100.7")).toBeNull();
    expect((await t.call(cookies.agent, "/api/desk/conversations")).status).toBe(401);   // that session was ended
    // The other account has no such rule.
    expect(await signIn(t.DEMO.b.user.email, t.DEMO.b.user.password, undefined, "198.51.100.7")).toHaveProperty("token");
    await post("/api/desk/session-rules", {});
    cookies.agent = (await login("agent@harborbikes.example", "made-up-pass-agent")).cookie;
  });
});

describe("single sign-on by OpenID Connect, against a local identity server (task 142)", () => {
  let idp: http.Server, issuer = "", kid = "k1";
  const keys = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 }), other = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  const pending = new Map<string, { nonce: string; challenge: string; redirect: string }>();
  let next: { email: string; verified?: boolean; alg?: string; signWith?: crypto.KeyObject; aud?: string; iss?: string; expIn?: number; nonce?: string } = { email: "agent@harborbikes.example" };
  const sign = (claims: Record<string, unknown>, alg = "RS256", key = keys.privateKey) => { const h = Buffer.from(JSON.stringify({ alg, kid, typ: "JWT" })).toString("base64url"), p = Buffer.from(JSON.stringify(claims)).toString("base64url"); return `${h}.${p}.${alg === "none" ? "" : crypto.sign("RSA-SHA256", Buffer.from(`${h}.${p}`), key).toString("base64url")}`; };
  beforeAll(async () => {
    idp = http.createServer((req, res) => { let raw = ""; req.on("data", (c) => { raw += c; }); req.on("end", () => {
      const u = new URL(req.url ?? "/", issuer), json = (d: unknown, status = 200) => { res.statusCode = status; res.setHeader("content-type", "application/json"); res.end(JSON.stringify(d)); };
      if (u.pathname === "/.well-known/openid-configuration") return json({ issuer, authorization_endpoint: `${issuer}/authorize`, token_endpoint: `${issuer}/token`, jwks_uri: `${issuer}/keys` });
      if (u.pathname === "/keys") return json({ keys: [{ ...keys.publicKey.export({ format: "jwk" }), kid, alg: "RS256", use: "sig" }] });
      if (u.pathname === "/token") {
        const f = new URLSearchParams(raw), p = pending.get(String(f.get("code")));
        if (!p || f.get("client_secret") !== "made-up-client-secret" || crypto.createHash("sha256").update(String(f.get("code_verifier"))).digest("base64url") !== p.challenge) return json({ error: "invalid_grant" }, 400);
        pending.delete(String(f.get("code")));
        return json({ id_token: sign({ iss: next.iss ?? issuer, aud: next.aud ?? "inbox-client", sub: "u-1", email: next.email, email_verified: next.verified ?? true, nonce: next.nonce ?? p.nonce, exp: Math.floor(Date.now() / 1000) + (next.expIn ?? 300), iat: Math.floor(Date.now() / 1000) }, next.alg ?? "RS256", next.signWith ?? keys.privateKey) });
      }
      json({}, 404);
    }); });
    await new Promise<void>((r) => idp.listen(0, "127.0.0.1", () => r()));
    issuer = `http://127.0.0.1:${(idp.address() as AddressInfo).port}`;
  });
  afterAll(async () => { await new Promise((r) => idp.close(() => r(null))); });

  /** Do what the person's browser does: start, "sign in" at the identity server, come back to the callback. */
  const flow = async (email: string, tamper: (cb: URL) => void = () => undefined) => {
    await freshLimit();
    const start = await fetch(`${t.base}/api/sso/start`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email }) });
    if (!start.ok) return { started: false, status: start.status, cookie: "", text: ((await start.json()) as any).error as string };
    const auth = new URL(((await start.json()) as any).url);
    const code = crypto.randomBytes(8).toString("hex");
    pending.set(code, { nonce: auth.searchParams.get("nonce")!, challenge: auth.searchParams.get("code_challenge")!, redirect: auth.searchParams.get("redirect_uri")! });
    const cb = new URL(auth.searchParams.get("redirect_uri")!); cb.searchParams.set("code", code); cb.searchParams.set("state", auth.searchParams.get("state")!);
    tamper(cb);
    const res = await fetch(cb, { redirect: "manual" });
    return { started: true, status: res.status, cookie: (res.headers.get("set-cookie") ?? "").split(";")[0], text: res.status === 302 ? "" : await res.text(), auth, cb };
  };

  it("setting it up needs a sign-in system that can be read, a client id and a secret, and the secret is stored encrypted", async () => {
    expect((await post("/api/desk/sso", { issuer: `${issuer}/nope`, clientId: "inbox-client", clientSecret: "made-up-client-secret" })).why).toMatch(/could not be read/);
    expect((await post("/api/desk/sso", { issuer, clientId: "", clientSecret: "x" })).ok).toBe(false);
    expect((await post("/api/desk/sso", { issuer, clientId: "inbox-client", clientSecret: "made-up-client-secret" })).ok).toBe(true);
    const { sys } = await import("../src/server/db");
    expect((await sys((q) => q.query(`SELECT client_secret_enc FROM sso_configs`))).rows[0].client_secret_enc).not.toContain("made-up-client-secret");
    expect((await t.call(cookies.owner, "/api/desk/sso")).body).toMatchObject({ issuer, clientId: "inbox-client", required: false, callback: `${t.base}/api/sso/callback` });
    expect(JSON.stringify((await t.call(cookies.owner, "/api/desk/sso")).body)).not.toContain("made-up-client-secret");
  });

  it("a person on the account signs in through it and gets a working session with their own role", async () => {
    next = { email: "agent@harborbikes.example" };
    const out = await flow("agent@harborbikes.example");
    expect(out.status).toBe(302); expect(out.cookie).toMatch(/^inbox_session=/);
    expect(out.auth!.searchParams.get("code_challenge_method")).toBe("S256"); expect(out.auth!.searchParams.get("scope")).toBe("openid email");
    const me = await (await fetch(`${t.base}/api/me`, { headers: { cookie: out.cookie } })).json() as any;
    expect(me).toMatchObject({ email: "agent@harborbikes.example", role: "agent", account: "Harbor Bikes" });
    expect((await t.rowsA(`SELECT detail FROM audit WHERE action = 'signed_in' ORDER BY id DESC LIMIT 1`))[0].detail).toEqual({ by: "single sign-on" });
  });

  const REFUSED: Array<[string, () => void, (cb: URL) => void]> = [
    ["an email that is on no account", () => { next = { email: "stranger@example.com" }; }, () => undefined],
    ["an email that belongs to a person on another account", () => { next = { email: "sam@quill.example" }; }, () => undefined],
    ["an email the sign-in system has not checked", () => { next = { email: "agent@harborbikes.example", verified: false }; }, () => undefined],
    ["a token signed with someone else's key", () => { next = { email: "agent@harborbikes.example", signWith: other.privateKey }; }, () => undefined],
    ["a token that says it is not signed at all", () => { next = { email: "agent@harborbikes.example", alg: "none" }; }, () => undefined],
    ["a token made for a different application", () => { next = { email: "agent@harborbikes.example", aud: "another-app" }; }, () => undefined],
    ["a token from a different issuer", () => { next = { email: "agent@harborbikes.example", iss: "https://evil.example" }; }, () => undefined],
    ["a token that has run out", () => { next = { email: "agent@harborbikes.example", expIn: -10 }; }, () => undefined],
    ["a token from a different sign-in (wrong one-time value)", () => { next = { email: "agent@harborbikes.example", nonce: "stolen-from-elsewhere" }; }, () => undefined],
    ["a changed state", () => { next = { email: "agent@harborbikes.example" }; }, (cb) => cb.searchParams.set("state", "made-up-state")],
    ["a code the sign-in system does not know", () => { next = { email: "agent@harborbikes.example" }; }, (cb) => cb.searchParams.set("code", "made-up-code")],
  ];
  for (const [what, arrange, tamper] of REFUSED) it(`refuses ${what}, and starts no session`, async () => {
    arrange();
    const before = (await (await import("../src/server/db")).sys((q) => q.query(`SELECT count(*)::int n FROM sessions`))).rows[0].n;
    const out = await flow("agent@harborbikes.example", tamper);
    expect(out.status).toBe(400); expect(out.cookie).toBe(""); expect(out.text).toMatch(/You were not signed in/);
    expect((await (await import("../src/server/db")).sys((q) => q.query(`SELECT count(*)::int n FROM sessions`))).rows[0].n).toBe(before);
  });

  it("the way back cannot be used twice, a switched-off person is refused, and an unknown email learns nothing", async () => {
    next = { email: "agent@harborbikes.example" };
    const first = await flow("agent@harborbikes.example");
    expect(first.status).toBe(302);
    expect((await fetch(first.cb!, { redirect: "manual" })).status).toBe(400);
    await post(`/api/desk/people/${ids.agent}`, { active: false });
    expect((await flow("agent@harborbikes.example")).started).toBe(false);
    await post(`/api/desk/people/${ids.agent}`, { active: true });
    const unknown = await flow("nobody-at-all@example.com"), noSso = await flow(t.DEMO.b.user.email);
    expect([unknown.status, unknown.text]).toEqual([noSso.status, noSso.text]);
  });

  it("when single sign-on is required, a password no longer signs in", async () => {
    expect((await post("/api/desk/sso", { issuer, clientId: "inbox-client", required: true })).ok).toBe(true);
    const out = await login("agent@harborbikes.example", "made-up-pass-agent");
    expect(out.status).toBe(403); expect(out.body.error).toMatch(/signs in through its own sign-in system/);
    expect((await login(t.DEMO.b.user.email, t.DEMO.b.user.password)).status).toBe(200);
    await post("/api/desk/sso", { issuer, clientId: "inbox-client", required: false });
  });
});
