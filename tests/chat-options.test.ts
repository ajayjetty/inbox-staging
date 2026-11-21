import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { boot, type Booted } from "./helper";

let t: Booted;
beforeAll(async () => { t = await boot(); });
afterAll(async () => { await t.stop(); });
const KEY = "demo-harbor-bikes";
const page = async (path: string, init: RequestInit = {}) => { const res = await fetch(`${t.base}${path}`, { redirect: "manual", ...init }); return { status: res.status, text: await res.text(), cookie: (res.headers.get("set-cookie") ?? "").split(";")[0], location: res.headers.get("location"), csp: res.headers.get("content-security-policy") ?? "" }; };
const say = (cookie: string, message: string, path = `/c/${KEY}`) => page(path, { method: "POST", headers: { cookie, "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ message }).toString() });

describe("the chat script's options (task 161)", () => {
  const source = readFileSync("public/widget.js", "utf8");
  it("carries the same words, in the same four languages, as the server's table", async () => {
    const { CHAT_TEXT } = await import("../src/server/chatText");
    const inScript = new Function(`return ${/var TEXT = (\{[\s\S]*?\n {2}\});/.exec(source)![1]}`)();
    expect(inScript).toEqual(JSON.parse(JSON.stringify(CHAT_TEXT)));
    expect(Object.keys(CHAT_TEXT)).toEqual(["en", "es", "fr", "de"]);
    const keys = Object.keys(CHAT_TEXT.en);
    for (const lang of Object.values(CHAT_TEXT)) { expect(Object.keys(lang)).toEqual(keys); for (const v of Object.values(lang)) expect(v.length).toBeGreaterThan(1); }
  });

  it("reads its options from the tag, falls back for bad values, and still puts every message on the page as text", () => {
    // Run the script against a tiny stand-in for a page and look at what it built.
    const run = (attrs: Record<string, string>, language = "en-GB") => {
      const made: any[] = [];
      const node = (tag: string): any => ({ tag, children: [] as any[], attrs: {} as Record<string, string>, classList: { toggle() {} }, style: {}, textContent: "", className: "",
        setAttribute(k: string, v: string) { this.attrs[k] = v; }, appendChild(c: any) { this.children.push(c); return c; }, addEventListener() {}, focus() {} });
      const doc = { currentScript: { src: "https://desk.example/widget.js", getAttribute: (k: string) => attrs[k] ?? null }, createElement: (tag: string) => { const n = node(tag); made.push(n); return n; }, head: node("head"), body: node("body"), getElementsByTagName: () => [] };
      const win = { crypto: { getRandomValues: (a: Uint8Array) => a.fill(7) }, localStorage: { getItem: () => null, setItem() {} } };
      new Function("document", "window", "navigator", "console", "fetch", "setInterval", "clearInterval", source)(doc, win, { language }, { warn() {} }, () => Promise.resolve({ json: () => ({}) }), () => 0, () => {});
      const byId = (id: string) => made.find((n) => n.id === id);
      return { css: made.find((n) => n.tag === "style").textContent as string, btn: byId("ibx-btn"), head: byId("ibx-head"), input: byId("ibx-input"), send: byId("ibx-send"), msgs: byId("ibx-msgs"), made };
    };
    const plain = run({ "data-chat-key": "k" });
    expect(plain.css).toContain("right:24px");
    expect(plain.css).toContain("background:#1f5eff;color:#fff");
    expect(plain.head.textContent).toBe("Ask us a question");
    expect(plain.msgs.children.length).toBe(0);

    const set = run({ "data-chat-key": "k", "data-color": "#0a7d4f", "data-position": "left", "data-language": "es", "data-title": "Harbor Bikes", "data-greeting": "Hola. <b>Pregunte</b> lo que quiera." });
    expect(set.css).toContain("left:24px");
    expect(set.css).not.toContain("right:24px");
    expect(set.css).toContain("background:#0a7d4f;color:#fff");
    expect(set.css).not.toContain("#1f5eff");
    expect(set.head.textContent).toBe("Harbor Bikes");
    expect(set.send.textContent).toBe("Enviar");
    expect(set.input.placeholder).toBe("Escriba su pregunta");
    expect(set.btn.attrs["aria-label"]).toBe("Abrir el chat");
    // The greeting is put on the page as text: markup in it stays words.
    expect(set.msgs.children[0].textContent).toBe("Hola. <b>Pregunte</b> lo que quiera.");
    expect(set.made.every((n) => !("innerHTML" in n))).toBe(true);
    expect(source).not.toMatch(/innerHTML|insertAdjacentHTML|document\.write|eval\(/);

    // A light colour gets dark text so it can be read; a bad colour or side is ignored.
    expect(run({ "data-chat-key": "k", "data-color": "#ffe600" }).css).toContain("background:#ffe600;color:#15181d");
    const bad = run({ "data-chat-key": "k", "data-color": "red;} body{display:none", "data-position": "top", "data-language": "xx" });
    expect(bad.css).toContain("background:#1f5eff");
    expect(bad.css).not.toContain("display:none}");
    expect(bad.css).toContain("right:24px");
    expect(bad.send.textContent).toBe("Send");
    // "auto" follows the browser.
    expect(run({ "data-chat-key": "k", "data-language": "auto" }, "de-AT").send.textContent).toBe("Senden");
    expect(run({ "data-chat-key": "k", "data-language": "auto" }, "ja-JP").send.textContent).toBe("Send");
  });
});

describe("the chat as a plain page with no script", () => {
  it("shows the business, runs no script, remembers the visitor by a cookie, and answers from the articles", async () => {
    const first = await page(`/c/${KEY}`);
    expect(first.status).toBe(200);
    expect(first.text).toContain("Harbor Bikes");
    expect(first.text).not.toMatch(/<script/i);
    expect(first.csp).toMatch(/default-src 'none'/);
    expect(first.csp).not.toMatch(/script-src/);
    expect(first.cookie).toMatch(/^ibx_v_demo-harbor-bikes=[A-Za-z0-9_-]{32}$/);
    const sent = await say(first.cookie, "What are your opening hours?");
    expect(sent.status).toBe(303);
    expect(sent.location).toBe(`/c/${KEY}`);
    const after = await page(`/c/${KEY}`, { headers: { cookie: first.cookie } });
    expect(after.text).toContain("What are your opening hours?");
    expect(after.text).toMatch(/Tuesday to Saturday/);
    expect(after.cookie).toBe(""); // the same visitor: no new cookie
    // Someone else, with no cookie or another cookie, sees none of it.
    expect((await page(`/c/${KEY}`)).text).not.toContain("opening hours?");
    expect((await page(`/c/${KEY}`, { headers: { cookie: "ibx_v_demo-harbor-bikes=" + "z".repeat(32) } })).text).not.toContain("opening hours?");
    // It is an ordinary web chat in the desk.
    expect((await t.rowsA(`SELECT 1 FROM conversations WHERE channel = 'web' AND visitor_key = $1`, [first.cookie.split("=")[1]])).length).toBe(1);
  });

  it("shows markup in a message as text, refuses an empty or too-long message, and speaks the visitor's language", async () => {
    const v = await page(`/c/${KEY}`);
    await say(v.cookie, `<script>alert(1)</script> <img src=x onerror=alert(2)> "quoted" & more`);
    const shown = (await page(`/c/${KEY}`, { headers: { cookie: v.cookie } })).text;
    expect(shown).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(shown).not.toMatch(/<script|<img/i);
    expect((await say(v.cookie, "x".repeat(801))).status).toBe(400);
    expect((await say(v.cookie, "   ")).status).toBe(400);
    const es = await page(`/c/${KEY}?lang=es`);
    expect(es.text).toContain("Enviar");
    expect(es.text).toContain('lang="es"');
    expect(es.text).toContain(`action="/c/${KEY}?lang=es"`);
    expect((await page(`/c/${KEY}`, { headers: { "accept-language": "fr-CA,fr;q=0.9" } })).text).toContain("Envoyer");
    expect((await page(`/c/${KEY}?lang=zz`)).text).toContain(">Send<");
    const none = await page(`/c/no-such-key`);
    expect(none.status).toBe(404);
    expect(none.text).toContain("not set up");
    expect((await page(`/c/${encodeURIComponent('"><script>')}`)).text).not.toMatch(/<script>/);
  });
});
