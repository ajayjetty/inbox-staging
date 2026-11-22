// QUALITY.md L5, for links inside the repository: every relative Markdown link points at a file that exists.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
const bad = [];
for (const f of execFileSync("git", ["ls-files", "*.md"], { encoding: "utf8" }).trim().split("\n")) {
  const text = readFileSync(f, "utf8").replace(/```[\s\S]*?```/g, "").replace(/`[^`\n]*`/g, "");
  for (const m of text.matchAll(/\]\(([^)\s]+)\)/g)) {
    const to = m[1].split("#")[0];
    if (!to || /^[a-z]+:/i.test(to)) continue;
    if (!existsSync(path.join(path.dirname(f), to.split(":")[0]))) bad.push(`${f}: ${m[1]}`);
  }
}
console.log(bad.length ? bad.join("\n") : "Every link inside the repository leads to a file.");
process.exit(bad.length ? 1 : 0);
