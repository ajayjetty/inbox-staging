// QUALITY.md L1: every bullet under "What V1 does" in the README has a row in quality/CLAIMS.md, and its named test exists.
import { existsSync, readFileSync } from "node:fs";
const readme = readFileSync("README.md", "utf8"), part = readme.slice(readme.indexOf("## What V1 does"), readme.indexOf("**What has not been proven"));
const bullets = [...part.matchAll(/^- (.+?)\.$/gm)].map((m) => m[1]);
const rows = new Map([...readFileSync("quality/CLAIMS.md", "utf8").matchAll(/^\| (.+?) \| `(tests\/[^`]+)` \| (.+?) \|$/gm)].map((m) => [m[1], { file: m[2], name: m[3] }]));
const problems = [];
if (!bullets.length) problems.push("no claims found in the README");
for (const b of bullets) {
  const r = rows.get(b);
  if (!r) { problems.push(`no proof row: ${b}`); continue; }
  if (!existsSync(r.file)) { problems.push(`${r.file} does not exist`); continue; }
  const names = [...readFileSync(r.file, "utf8").matchAll(/\bit(?:\.\w+\([^)]*\))?\("((?:[^"\\]|\\.)*)"/g)].map((m) => m[1]);
  if (!names.some((n) => n.includes(r.name))) problems.push(`${r.file} has no test whose name contains "${r.name}"`);
}
console.log(problems.length ? problems.join("\n") : `${bullets.length} README claims, each with a named test.`);
process.exit(problems.length ? 1 : 0);
