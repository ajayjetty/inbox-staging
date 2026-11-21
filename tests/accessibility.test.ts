import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const css = readFileSync("public/style.css", "utf8"), page = readFileSync("public/index.html", "utf8"), app = readFileSync("public/app.js", "utf8");
const lum = (hex: string) => { const c = [1, 3, 5].map((i) => { const v = parseInt(hex.slice(i, i + 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const ratio = (a: string, b: string) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const six = (h: string) => (h.length === 4 ? `#${h[1]}${h[1]}${h[2]}${h[2]}${h[3]}${h[3]}` : h);
const tokens = (block: string) => Object.fromEntries([...block.matchAll(/--([a-z-]+):(#[0-9a-fA-F]{6}|#[0-9a-fA-F]{3})\b/g)].map((m) => [m[1], six(m[2])]));

describe("what the accessibility walk fixed stays fixed (task 180)", () => {
  const light = tokens(css.slice(0, css.indexOf("\n"))), dark = tokens(/prefers-color-scheme: dark\) \{ :root \{([^}]*)\}/.exec(css)![1]);

  it("finding 1: body text and the grey text meet 4.5 to 1 on every surface they sit on, in both themes", () => {
    for (const [name, t] of [["light", light], ["dark", dark]] as const) {
      for (const surface of ["bg", "panel", "bubble"]) {
        expect(ratio(t.ink, t[surface]), `${name}: text on ${surface}`).toBeGreaterThanOrEqual(4.5);
        expect(ratio(t.muted, t[surface]), `${name}: grey text on ${surface}`).toBeGreaterThanOrEqual(4.5);
      }
      expect(ratio(t["accent-ink"], t.accent), `${name}: words on the main button`).toBeGreaterThanOrEqual(4.5);
      expect(ratio(t.warn, t["warn-bg"]), `${name}: warning tag`).toBeGreaterThanOrEqual(4.5);
      expect(ratio(t.ok, t["ok-bg"]), `${name}: ok tag`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("finding 2: the list puts keyboard focus and scroll back after it is redrawn", () => {
    expect(app).toMatch(/const focusedId = .*closest\("#list li"\)\?\.dataset\.id/);
    expect(app).toMatch(/again\.focus\(\{ preventScroll: true \}\)/);
    expect(app).toContain('"data-id": String(c.id)');
  });

  it("findings 3 and 4: a skip link is the first thing in the page, the navigation has a name, and the open tab says so", () => {
    expect(page.indexOf('<a id="skip"')).toBeGreaterThan(0);
    expect(page.indexOf('<a id="skip"')).toBeLessThan(page.indexOf("<input"));
    expect(page.indexOf('<a id="skip"')).toBeLessThan(page.indexOf("<button"));
    expect(page).toContain('<nav aria-label="Sections">');
    expect(page).toMatch(/class="tab on" aria-current="page"/);
    expect(app).toContain('t.setAttribute("aria-current", "page")');
    expect(css).toMatch(/\.skip:focus \{[^}]*left:8px/);
    expect(css).toMatch(/:focus-visible \{ outline:2px solid/);
  });

  it("finding 5 and 6: tick boxes and links are big enough, and a phone gets one pane at a time with 40 pixel targets", () => {
    expect(css).toMatch(/label\.row \{ min-height:24px; \}/);
    expect(css).toMatch(/input\[type=checkbox\], input\[type=radio\] \{ width:18px; height:18px; \}/);
    const phone = css.slice(css.indexOf("@media (max-width: 760px)"));
    expect(phone).toMatch(/min-height:40px/);
    expect(phone).toMatch(/body\.show-thread aside \{ display:none; \}/);
    expect(phone).toMatch(/header nav \{[^}]*overflow-x:auto/);
    expect(app).toContain('class: "back"');
    expect(page).toMatch(/<html lang="en"/);
    expect(page).toMatch(/<meta name="viewport" content="width=device-width, initial-scale=1/);
  });

  it("finding 8: no question or notice uses the browser's own pop-up boxes; each is a labelled dialog or a spoken notice in the page (task 201)", () => {
    for (const box of ["confirm", "prompt", "alert"]) expect(app.match(new RegExp(`(?<![A-Za-z.])${box}\\(`, "g")) ?? [], box).toEqual([]);
    expect((app.match(/await askYes\(/g) ?? []).length).toBeGreaterThanOrEqual(6);
    expect((app.match(/await askText\(/g) ?? []).length).toBeGreaterThanOrEqual(12);
    expect(page).toContain('<dialog id="ask" aria-labelledby="ask-q"></dialog>');
    expect(page).toContain('<div id="notices" aria-live="assertive"></div>');
    // The dialog is opened as a modal (focus stays inside, Esc cancels), names its question, and gives focus back.
    expect(app).toContain("d.showModal()");
    expect(app).toMatch(/d\.onclose = \(\) => \{[^}]*back\.focus\(\)/);
    expect(app).toContain('id: "ask-q"');
    // The safe choice has the focus first on a yes or no question, so Enter does not delete anything by accident.
    expect(app).toMatch(/text: T\("Cancel"\), "data-first": true, onclick: \(\) => done\(false\)/);
    // No function waits on a dialog without being able to wait.
    expect(app).not.toMatch(/(?<!async )\([^()]*\) => \{ if \(await ask/);
  });

  it("finding 15: something new is announced once in one sentence, and a refresh with nothing new says nothing (task 203)", async () => {
    // @ts-expect-error a plain JavaScript file served to the browser
    const { whatIsNew } = await import("../public/announce.js");
    const row = (id: number, who: string, at: string, unread = false, needsPerson = false) => ({ id, who, at, unread, needsPerson });
    const before = [row(1, "Ada Moreno", "t1"), row(2, "Tom Okafor", "t1", true)];
    expect(whatIsNew(null, before)).toBe(""); // the first draw: nothing is "new"
    expect(whatIsNew(before, before)).toBe(""); // a refresh with no change: silence
    expect(whatIsNew(before, [row(1, "Ada Moreno", "t1"), row(2, "Tom Okafor", "t1", true)])).toBe("");
    expect(whatIsNew(before, [row(1, "Ada Moreno", "t2", true), row(2, "Tom Okafor", "t1", true)])).toBe("New message from Ada Moreno.");
    expect(whatIsNew(before, [row(3, "Lena Fischer", "t2", true), ...before])).toBe("New message from Lena Fischer.");
    expect(whatIsNew(before, [row(1, "Ada Moreno", "t2", true), row(2, "Tom Okafor", "t3", true), row(3, "Lena Fischer", "t2", true), row(4, "Priya Raman", "t2", true)])).toBe("4 new messages, from Ada Moreno, Tom Okafor, Lena Fischer and others.");
    // A reply by the team moves the time but is not unread: nothing is said.
    expect(whatIsNew(before, [row(1, "Ada Moreno", "t2", false), row(2, "Tom Okafor", "t1", true)])).toBe("");
    expect(whatIsNew(before, [row(1, "Ada Moreno", "t1", false, true), row(2, "Tom Okafor", "t1", true)])).toBe("Ada Moreno is waiting for a person.");
    expect(page).toContain('<div id="announce" class="sr-only" role="status" aria-live="polite"></div>');
    expect(app).toMatch(/const said = whatIsNew\(lastDrawn, conversations\); if \(said\) \$\("#announce"\)\.textContent = said;/);
    expect(page).not.toMatch(/<ul id="list"[^>]*aria-live/); // the list itself is not a live region: it would speak every five seconds
  });

  it("finding 14: single-key shortcuts can be switched off, and the switch is remembered (task 204)", async () => {
    // @ts-expect-error a plain JavaScript file served to the browser
    const { singleKeysOn, setSingleKeys } = await import("../public/announce.js");
    const kept = new Map<string, string>(), store = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); } };
    expect(singleKeysOn(store)).toBe(true); // on unless switched off
    setSingleKeys(false, store);
    expect(singleKeysOn(store)).toBe(false);
    setSingleKeys(true, store);
    expect(singleKeysOn(store)).toBe(true);
    expect(singleKeysOn({ getItem() { throw new Error("blocked"); } })).toBe(true); // storage blocked: the shortcuts stay as they were
    expect(page).toContain('<input type="checkbox" id="single-keys" checked>');
    expect(app).toContain('if (!singleKeysOn() && e.key !== "?") return;');
    // Shortcuts never fire while a question is open or while typing.
    expect(app).toMatch(/if \(typing \|\| e\.ctrlKey \|\| e\.metaKey \|\| e\.altKey \|\| \$\("#desk"\)\.hidden \|\| \$\("#keys"\)\.open \|\| \$\("#ask"\)\.open\) return;/);
  });

  it("the page has one top heading and a title, and no picture without words", () => {
    expect((page.match(/<h1/g) ?? []).length).toBe(1);
    expect(page).toMatch(/<title>[^<]+<\/title>/);
    expect(page).not.toMatch(/<img(?![^>]*\balt=)/);
    expect(app).not.toMatch(/el\("img", \{(?![^}]*\balt)/);
  });
});
