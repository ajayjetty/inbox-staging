// QUALITY.md check B5: a failure is never shown as an empty result, and nothing fails quietly.
//   node scripts/check-silent-catches.mjs        exits 1 if a failure is thrown away somewhere that has not been reviewed
// It finds every place in src/ where an error is caught WITHOUT being looked at: `.catch(() => ...)`, `catch { ... }`
// and `.then(ok, () => ...)`. Each must be on the reviewed list (quality/reviewed-catches.json) with the reason it is
// not a hidden failure. A new one fails the check; so does a list entry that no longer matches anything.
import { readdirSync, readFileSync } from "node:fs";

const SHAPES = [/\.catch\(\(\)\s*=>/, /\bcatch\s*\{/, /\.then\([^()]*\([^()]*\)\s*=>[^,]*,\s*\(\)\s*=>/];
export function findSilentCatches(dir = "src/server") {
  const hits = [];
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".ts")).sort()) {
    readFileSync(`${dir}/${file}`, "utf8").split("\n").forEach((line, i) => { if (SHAPES.some((s) => s.test(line))) hits.push({ file, line: i + 1, text: line.trim() }); });
  }
  return hits;
}
export function checkSilentCatches(reviewed = JSON.parse(readFileSync("quality/reviewed-catches.json", "utf8")), hits = findSilentCatches()) {
  const problems = [], used = new Set();
  for (const h of hits) {
    const entry = reviewed.find((r) => r.file === h.file && h.text.includes(r.has));
    if (!entry) problems.push(`${h.file}:${h.line} throws an error away and is not on the reviewed list: ${h.text.slice(0, 140)}`);
    else used.add(entry);
  }
  // An entry may record a site that is known to be wrong and not yet fixed. It keeps the check failing until it is.
  for (const r of reviewed) if (/^NOT ACCEPTABLE/.test(r.why ?? "")) problems.push(`${r.file} "${r.has}" is on the list as not acceptable and is not fixed yet`);
  for (const r of reviewed) { if (!used.has(r)) problems.push(`the reviewed list names ${r.file} "${r.has}" but nothing there matches any more: remove the entry`); if (!r.why || r.why.length < 30) problems.push(`the entry for ${r.file} "${r.has}" has no real reason`); }
  return { hits: hits.length, reviewed: reviewed.length, problems };
}
if (process.argv[1] && process.argv[1].endsWith("check-silent-catches.mjs")) {
  const out = checkSilentCatches();
  console.log(`${out.hits} places catch an error without looking at it; ${out.reviewed} are reviewed.`);
  for (const p of out.problems) console.log(`PROBLEM: ${p}`);
  process.exit(out.problems.length ? 1 : 0);
}
