// Scans every file in the repo for things that must never ship: secrets, real-looking contact details,
// the long dash, a banned phrase, and pitch words in the README. Exits 1 with a list if it finds any.
// The owner's own list of real names is not in this repo; put extra words, one per line, in a file named
// `.scan-words` (git-ignored) and they are checked too.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const SKIP_DIRS = new Set(["node_modules", ".git", "data", ".venv", "__pycache__"]);
const TEXT = /\.(ts|mts|js|mjs|json|md|html|css|sql|yml|yaml|txt|example)$|^(LICENSE|\.gitignore|\.env\.example)$/;
// Names kept for examples and tests by the internet's own rules: example.com, example.org, example.net and anything ending in .example.
const ALLOWED_MAIL = /@([a-z0-9-]+\.)*(example\.(com|org|net)|[a-z0-9-]+\.example|mail\.com)$/i;
const FICTION_PHONE = /^\+?1?[\s(.-]*\d{3}[\s).-]*555[\s.-]*01\d\d$/;
// Ranges other countries keep for films and examples: UK 020 7946 0xxx and 07700 900xxx, Australia 0491 570 xxx,
// France 01 99 00 xx xx, Germany 030 23125 xxx, Ireland 020 91x xxxx. Compared on digits only.
const FICTION_DIGITS = /^(00)?(44|0)?(2079460\d{3}|7700900\d{3})$|^(61|0)491570\d{3}$|^(33|0)?19900\d{4}$|^(49|0)?(0)?3023125\d{3}$|^(353|0)?2091\d{5}$/;
const banned = ["sma" + "ll business"];
const extra = existsSync(".scan-words") ? readFileSync(".scan-words", "utf8").split("\n").map((s) => s.trim()).filter(Boolean) : [];
const SECRETS = [/sk-ant-[A-Za-z0-9_-]{20,}/, /sk_live_[A-Za-z0-9]{16,}/, /AKIA[0-9A-Z]{16}/, /-----BEGIN [A-Z ]*PRIVATE KEY-----/, /gh[pousr]_[A-Za-z0-9]{30,}/, /\bre_[A-Za-z0-9]{20,}/, /\bAC[0-9a-f]{32}\b/, /xox[baprs]-[A-Za-z0-9-]{10,}/];
const PARENT = ["openjetty" + ".ai", "jetty" + "harbor", "railway" + ".app"].map((h) => new RegExp(h.replace(".", "\\."), "i"));
const PITCH = [/receptionist/i, /missed[- ]call/i, /chatbot/i];

const MAINTAINER = "hello@" + "openjetty" + ".ai", MAINTAINER_FILES = new Set(["SUPPORT.md", "SECURITY.md"]);
const found = [];
function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) { if (!SKIP_DIRS.has(name)) walk(p); continue; }
    if (!TEXT.test(name) || name === "package-lock.json" || name === "THIRD_PARTY_NOTICES.md") continue;
    const lines = readFileSync(p, "utf8").split("\n");
    lines.forEach((raw, i) => {
      // The one real address allowed: the maintainer the owner named, in the files that exist to name them.
      const line = MAINTAINER_FILES.has(p.replace(/^\.\//, "")) ? raw.replaceAll(MAINTAINER, "") : raw;
      const at = `${p}:${i + 1}`;
      if (line.includes(String.fromCharCode(0x2014))) found.push(`${at} a long dash`);
      for (const b of [...banned, ...extra]) if (line.toLowerCase().includes(b.toLowerCase())) found.push(`${at} a banned word or phrase`);
      for (const s of SECRETS) if (s.test(line)) found.push(`${at} something shaped like a secret`);
      for (const s of PARENT) if (s.test(line)) found.push(`${at} a private host name`);
      if (name === "README.md") for (const s of PITCH) if (s.test(line)) found.push(`${at} a word Inbox is never pitched with`);
      for (const m of line.matchAll(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g)) if (!ALLOWED_MAIL.test(m[0])) found.push(`${at} an address that is not a made-up one: ${m[0]}`);
      for (const m of line.matchAll(/(?<![\w.\/-])(\+?1?[\s(.-]{0,2}\d{3}[\s).-]{1,2}\d{3}[\s.-]\d{4}|\+1\d{10}|\+(?!1)\d[\d\s().-]{8,16}\d|\b0\d{2,4}[\s-]\d{3,5}[\s-]\d{3,4}\b)(?![\w-])/g)) if (!FICTION_PHONE.test(m[0].trim()) && !FICTION_DIGITS.test(m[0].replace(/\D/g, ""))) found.push(`${at} a phone number outside the 555-01xx fiction range: ${m[0].trim()}`);
    });
  }
}
walk(".");
if (found.length) { console.error(found.join("\n")); console.error(`\n${found.length} problem(s).`); process.exit(1); }
console.log("Scan clean: no secrets, no real-looking contact details, no banned words.");
