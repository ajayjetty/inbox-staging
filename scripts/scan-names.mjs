// Scans every file in the repo for things that must never ship: secrets, real-looking contact details,
// the long dash, a banned phrase, and pitch words in the README. Exits 1 with a list if it finds any.
// The owner's own list of real names is not in this repo; put extra words, one per line, in a file named
// `.scan-words` (git-ignored) and they are checked too.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const SKIP_DIRS = new Set(["node_modules", ".git", "data"]);
const TEXT = /\.(ts|mts|js|mjs|json|md|html|css|sql|yml|yaml|txt|example)$|^(LICENSE|\.gitignore|\.env\.example)$/;
// Names kept for examples and tests by the internet's own rules: example.com, example.org, example.net and anything ending in .example.
const ALLOWED_MAIL = /@([a-z0-9-]+\.)*(example\.(com|org|net)|[a-z0-9-]+\.example|mail\.com)$/i;
const FICTION_PHONE = /^\+?1?[\s(.-]*\d{3}[\s).-]*555[\s.-]*01\d\d$/;
const banned = ["sma" + "ll business"];
const extra = existsSync(".scan-words") ? readFileSync(".scan-words", "utf8").split("\n").map((s) => s.trim()).filter(Boolean) : [];
const SECRETS = [/sk-ant-[A-Za-z0-9_-]{20,}/, /sk_live_[A-Za-z0-9]{16,}/, /AKIA[0-9A-Z]{16}/, /-----BEGIN [A-Z ]*PRIVATE KEY-----/, /gh[pousr]_[A-Za-z0-9]{30,}/, /\bre_[A-Za-z0-9]{20,}/, /\bAC[0-9a-f]{32}\b/, /xox[baprs]-[A-Za-z0-9-]{10,}/];
const PARENT = ["openjetty" + ".ai", "jetty" + "harbor", "railway" + ".app"].map((h) => new RegExp(h.replace(".", "\\."), "i"));
const PITCH = [/receptionist/i, /missed[- ]call/i, /chatbot/i];

const found = [];
function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) { if (!SKIP_DIRS.has(name)) walk(p); continue; }
    if (!TEXT.test(name) || name === "package-lock.json") continue;
    const lines = readFileSync(p, "utf8").split("\n");
    lines.forEach((line, i) => {
      const at = `${p}:${i + 1}`;
      if (line.includes(String.fromCharCode(0x2014))) found.push(`${at} a long dash`);
      for (const b of [...banned, ...extra]) if (line.toLowerCase().includes(b.toLowerCase())) found.push(`${at} a banned word or phrase`);
      for (const s of SECRETS) if (s.test(line)) found.push(`${at} something shaped like a secret`);
      for (const s of PARENT) if (s.test(line)) found.push(`${at} a private host name`);
      if (name === "README.md") for (const s of PITCH) if (s.test(line)) found.push(`${at} a word Inbox is never pitched with`);
      for (const m of line.matchAll(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g)) if (!ALLOWED_MAIL.test(m[0])) found.push(`${at} an address that is not a made-up one: ${m[0]}`);
      for (const m of line.matchAll(/(?<![\w.\/-])(\+?1?[\s(.-]{0,2}\d{3}[\s).-]{1,2}\d{3}[\s.-]\d{4}|\+1\d{10})(?![\w-])/g)) if (!FICTION_PHONE.test(m[0].trim())) found.push(`${at} a phone number outside the 555-01xx fiction range: ${m[0].trim()}`);
    });
  }
}
walk(".");
if (found.length) { console.error(found.join("\n")); console.error(`\n${found.length} problem(s).`); process.exit(1); }
console.log("Scan clean: no secrets, no real-looking contact details, no banned words.");
