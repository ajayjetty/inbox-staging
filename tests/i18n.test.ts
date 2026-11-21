import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
// @ts-expect-error a plain JavaScript file served to the browser
import { DICT, LANGS, T, setLang, currentLang, labels } from "../public/i18n.js";

const app = readFileSync("public/app.js", "utf8"), page = readFileSync("public/index.html", "utf8");

describe("the desk's labels in two languages (task 179)", () => {
  it("shows a label in Spanish when the table has it, and in English when it does not or when English is chosen", () => {
    expect(Object.keys(LANGS)).toEqual(["en", "es"]);
    setLang("en");
    expect(T("Send")).toBe("Send");
    expect(T("Waiting on customer")).toBe("Waiting on customer");
    setLang("es");
    expect(currentLang()).toBe("es");
    expect(T("Send")).toBe("Enviar");
    expect(T("Waiting on customer")).toBe("Esperando al cliente");
    expect(T("Conversations")).toBe("Conversaciones");
    expect(T("A label nobody has translated yet")).toBe("A label nobody has translated yet");
    expect(T("constructor")).toBe("constructor"); // not fooled by words that are also property names
    const STATUS = labels({ open: "Open", solved: "Solved", closed: "Closed" });
    expect([STATUS.open, STATUS.solved, STATUS.closed]).toEqual(["Abierta", "Resuelta", "Cerrada"]);
    expect(Object.keys(STATUS)).toEqual(["open", "solved", "closed"]); // what is sent to the server does not change
    setLang("xx");
    expect(currentLang()).toBe("en");
  });

  it("covers the working screens: every tab, status, and the buttons of a conversation have a Spanish label", () => {
    const es = DICT.es as Record<string, string>;
    const must = ["Conversations", "Customers", "Knowledge", "Reports", "Sent", "Audit trail", "People and security", "Setup", "Sign in", "Sign out", "Open", "Waiting on us", "Waiting on customer", "Solved", "Closed",
      "Send", "Send this reply", "Discard draft", "Ask the AI for a draft", "Add internal note", "Save note", "Add a tag", "Needs a person", "Draft waiting", "Website chat", "Email", "Text", "Your reply",
      "Draft written by the AI. Read it, change it if you like, then send.", "This person has asked not to be contacted on this channel. A reply will be refused.", "Write a reply. It is sent only when you press Send."];
    expect(must.filter((k) => !es[k])).toEqual([]);
    expect(Object.keys(es).length).toBeGreaterThan(150);
    for (const [k, v] of Object.entries(es)) { expect(v.trim().length, k).toBeGreaterThan(0); expect(v, k).not.toContain(String.fromCharCode(0x2014)); }
  });

  it("has no entry for a label the desk does not use, so the table cannot drift from the screens", () => {
    const used = (k: string) => app.includes(JSON.stringify(k)) || page.includes(`>${k}<`) || page.includes(`>${k} <`) || page.includes(`"${k}"`) || new RegExp(`>\\s*${k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*<`).test(page);
    expect(Object.keys(DICT.es).filter((k) => !used(k))).toEqual([]);
  });

  it("only fixed labels written in the code are ever looked up: nothing a customer wrote can be translated", () => {
    // Every call of T in the screen code is given a plain string written right there, or picks between such strings.
    const calls = [...app.matchAll(/\bT\(([^)]{0,40})/g)].map((m) => m[1]);
    expect(calls.length).toBeGreaterThan(190);
    const notLiteral = calls.filter((c) => !/^"/.test(c) && !/^draft \? \(?(draft\.made_by|T\()/.test(c) && !/^o\[k\]/.test(c));
    expect(notLiteral).toEqual([]);
    // The places customer text is put on the page do not pass through T.
    for (const raw of ["text: m.body", "text: who", "text: c.name", "text: n.body"]) if (app.includes(raw)) expect(app).not.toContain(raw.replace("text: ", "text: T("));
    expect(app).not.toMatch(/T\((m|c|n|d|o|p|r)\.(body|name|subject|email|title)\)/);
  });

  it("how much is translated is written down, not guessed", () => {
    const literals = new Set([...app.matchAll(/\bT\(("(?:[^"\\]|\\.)*")\)/g)].map((m) => JSON.parse(m[1])));
    const done = [...literals].filter((k) => (DICT.es as Record<string, string>)[k]);
    const share = Math.round((done.length / literals.size) * 100);
    // docs/languages.md states this number. If you add labels or translations, update it there.
    expect(readFileSync("docs/languages.md", "utf8")).toContain(`${done.length} of ${literals.size}`);
    expect(share).toBeGreaterThan(40);
  });
});
