// Check the licence of every package the project installs, and write the list down.
//   npm run licences            check, and write docs/licences.md
//   node scripts/check-licences.mjs --check     check only (exit 1 on a problem)
// It reads package-lock.json, so it needs no network. A package with a copyleft licence, or with none stated, is a
// problem to look at by hand. "A or B" is fine when either is permissive; "A and B" needs both to be.
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const PERMISSIVE = /^(MIT|MIT-0|ISC|BSD-2-Clause|BSD-3-Clause|0BSD|Apache-2\.0|PSF-2\.0|Python-2\.0|Unlicense|CC0-1\.0|BlueOak-1\.0\.0|Zlib|CC-BY-4\.0|WTFPL)$/;
const COPYLEFT = /\b(A?GPL|LGPL|MPL|EPL|EUPL|CDDL|OSL|SSPL|CC-BY-SA|CC-BY-NC|CECILL)/i;

/** "ok", "copyleft" or "unknown" for one licence expression as package.json writes it. */
export function judge(expression) {
  const text = String(expression ?? "").trim().replace(/^\(|\)$/g, "");
  if (!text) return "unknown";
  if (/ OR /i.test(text)) { const parts = text.split(/ OR /i).map(judge); return parts.includes("ok") ? "ok" : parts.includes("copyleft") ? "copyleft" : "unknown"; }
  if (/ AND /i.test(text)) { const parts = text.split(/ AND /i).map(judge); return parts.includes("copyleft") ? "copyleft" : parts.every((p) => p === "ok") ? "ok" : "unknown"; }
  if (PERMISSIVE.test(text.replace(/\+$/, ""))) return "ok";
  return COPYLEFT.test(text) ? "copyleft" : "unknown";
}

export function readLock(file = "package-lock.json") {
  const lock = JSON.parse(readFileSync(file, "utf8"));
  return Object.entries(lock.packages).filter(([p]) => p).map(([p, v]) => ({ name: p.replace(/^.*node_modules\//, ""), version: v.version, licence: v.license ?? "", dev: !!v.dev, verdict: judge(v.license) }));
}

/** The Python packages of the optional analysis notebooks, when their folder is there. They are not installed by npm install and not shipped. */
export function readPython(dir = "analytics/.venv") {
  if (!existsSync(dir)) return null;
  const lib = path.join(dir, "lib"), py = existsSync(lib) ? readdirSync(lib).find((d) => d.startsWith("python")) : null;
  if (!py) return null;
  const site = path.join(lib, py, "site-packages");
  return readdirSync(site).filter((d) => d.endsWith(".dist-info")).map((d) => {
    const meta = existsSync(path.join(site, d, "METADATA")) ? readFileSync(path.join(site, d, "METADATA"), "utf8").split("\n\n")[0] : "";
    const field = (name) => (new RegExp(`^${name}: (.+)$`, "m").exec(meta)?.[1] ?? "").trim();
    const classifiers = [...meta.matchAll(/^Classifier: License :: (?:OSI Approved :: )?(.+)$/gm)].map((m) => m[1].trim());
    const licence = field("License-Expression") || (field("License").length < 60 ? field("License") : "") || classifiers.join(" / ") || "(see the package)";
    return { name: field("Name") || d, version: field("Version"), licence };
  }).sort((a, b) => a.name.localeCompare(b.name));
}

if (process.argv[1] && import.meta.url.endsWith(path.basename(process.argv[1]))) {
  const all = readLock(), bad = all.filter((p) => p.verdict !== "ok");
  const count = (list) => Object.entries(list.reduce((m, p) => ({ ...m, [p.licence || "(none stated)"]: (m[p.licence || "(none stated)"] ?? 0) + 1 }), {})).sort((a, b) => b[1] - a[1]);
  const prod = all.filter((p) => !p.dev), dev = all.filter((p) => p.dev);
  console.log(`${all.length} packages: ${prod.length} the server runs, ${dev.length} for development and tests only.`);
  for (const p of bad) console.log(`LOOK AT THIS: ${p.name}@${p.version} is "${p.licence || "(none stated)"}" (${p.verdict})`);
  if (!process.argv.includes("--check")) {
    const table = (list) => ["| Licence | Packages |", "|---|---|", ...count(list).map(([l, n]) => `| ${l} | ${n} |`)].join("\n");
    const python = readPython();
    writeFileSync("docs/licences.md", `# Licences of the packages Inbox installs

Made by \`npm run licences\` from \`package-lock.json\`. Do not edit by hand. Inbox itself is MIT.

**Result: ${bad.length ? `${bad.length} package(s) need a look, listed at the end.` : "no copyleft package, and none without a stated licence."}** The check reads what each package states about itself in the lock file. It does not read the licence texts, and it is not legal advice.

## What the server runs (${prod.length} packages)

${table(prod)}

Where a package offers a choice ("A OR B"), the permissive one is taken. One does: \`@zone-eu/mailsplit\` is offered under MIT or the EUPL, and is used under MIT.

## Development and tests only (${dev.length} packages)

These are not part of a running install.

${table(dev)}
${python ? `
## The optional analysis notebooks (Python, ${python.length} packages)

Not installed by \`npm install\`, not needed by the server, and not shipped: they are installed only by someone who follows \`analytics/README.md\`. Listed as each package states it; this list is **not** judged by the check above.
${(() => { const c = python.filter((p) => COPYLEFT.test(p.licence)); return c.length ? `\n**${c.length} of these state a copyleft licence** (${c.map((p) => `${p.name}: ${p.licence}`).join("; ")}). They come in as dependencies of the analysis libraries. If you pass the notebooks on with their packages, read those licences.\n` : "\nNone of these states a copyleft licence.\n"; })()}
| Package | Version | Licence as stated |
|---|---|---|
${python.map((p) => `| ${p.name} | ${p.version} | ${p.licence.replace(/\|/g, "/")} |`).join("\n")}
` : `
## The optional analysis notebooks (Python)

Their packages are named in \`analytics/requirements.txt\`. They were not installed on the machine that made this file, so they are not listed here.
`}${bad.length ? `\n## Needs a look\n\n${bad.map((p) => `- ${p.name}@${p.version}: "${p.licence || "(none stated)"}"`).join("\n")}\n` : ""}`);
    console.log("Wrote docs/licences.md");
  }
  process.exit(bad.length ? 1 : 0);
}
