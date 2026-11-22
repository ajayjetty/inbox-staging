// Writes THIRD_PARTY_NOTICES.md: every package the server runs, its version, licence, and its own licence text.
//   node scripts/third-party-notices.mjs          write the file
//   node scripts/third-party-notices.mjs --check  fail if the file is out of date or a package has no licence stated
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const OUT = "THIRD_PARTY_NOTICES.md";
const lock = JSON.parse(readFileSync("package-lock.json", "utf8"));
const rows = Object.entries(lock.packages)
  .filter(([path, p]) => path.startsWith("node_modules/") && !p.dev)
  .map(([path, p]) => {
    // Optional packages differ by machine (one binary per platform), so they are listed from the lock file and the result is the same everywhere.
    if (p.optional) return { name: path.replace(/^.*node_modules\//, ""), version: p.version, licence: p.license ?? null, text: null };
    const own = JSON.parse(readFileSync(join(path, "package.json"), "utf8"));
    const file = readdirSync(path).filter((f) => /^(licen[cs]e|copying|notice)/i.test(f)).sort()[0];
    const licence = typeof own.license === "string" ? own.license : own.license?.type ?? p.license ?? null;
    return { name: own.name, version: own.version, licence, text: file ? readFileSync(join(path, file), "utf8").replace(/\r\n/g, "\n").trim() : null };
  })
  .sort((a, b) => `${a.name}@${a.version}`.localeCompare(`${b.name}@${b.version}`, "en"));

const missing = rows.filter((r) => !r.licence);
const body = [
  "# Third-party notices",
  "",
  `Inbox is MIT licensed. The server runs these ${rows.length} packages. Generated from \`package-lock.json\` by \`scripts/third-party-notices.mjs\`. Do not edit by hand.`,
  "",
  "| Package | Version | Licence | Licence text in the package |",
  "|---|---|---|---|",
  ...rows.map((r) => `| ${r.name} | ${r.version} | ${r.licence ?? "NOT STATED"} | ${r.text ? "below" : "not included"} |`),
  "",
  ...rows.filter((r) => r.text).flatMap((r) => [`## ${r.name} ${r.version}`, "", "````text", r.text, "````", ""]),
].join("\n");

if (missing.length) { console.error(`No licence stated: ${missing.map((r) => r.name).join(", ")}`); process.exit(1); }
if (process.argv.includes("--check")) {
  if (!existsSync(OUT) || readFileSync(OUT, "utf8") !== body) { console.error(`${OUT} is out of date. Run: node scripts/third-party-notices.mjs`); process.exit(1); }
  console.log(`${OUT} matches the ${rows.length} packages the server runs.`);
} else {
  writeFileSync(OUT, body);
  console.log(`Wrote ${OUT}: ${rows.length} packages, ${rows.filter((r) => !r.text).length} ship no licence text.`);
}
