// QUALITY.md A4: code never reads a customer's words to decide what they mean.
// Every file in src/server that uses a text-matching call is on quality/word-matching.json with its class and count.
// A new match in any file fails until it is reviewed. "owed-V2/V3" is known debt in code that V1 does not rely on.
import { readdirSync, readFileSync } from "node:fs";
const MATCH = /\.test\(|\.match\(|\.matchAll\(|\.includes\(|\.startsWith\(|\.endsWith\(|new RegExp|\.exec\(|\.search\(/;
export function checkWords(dir = "src/server", list = JSON.parse(readFileSync("quality/word-matching.json", "utf8"))) {
  const problems = [], byFile = new Map(list.map((e) => [e.file, e]));
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".ts"))) {
    const text = readFileSync(`${dir}/${f}`, "utf8"), n = text.split("\n").filter((l) => MATCH.test(l)).length, e = byFile.get(f);
    if (n && !e) problems.push(`${f}: ${n} text matches and no review`);
    else if (e && n > e.hits) problems.push(`${f}: ${n} text matches, ${e.hits} reviewed. Review the new ones and update the list`);
    if (f !== "reader.ts" && /from "\.\/standInReader"/.test(text)) problems.push(`${f} imports the stand-in word lists; only reader.ts may`);
    if (f !== "standInReader.ts" && f !== "language.ts" && /\b(isOptOutRequest|asksForPerson|isUpset|detectLanguage)\(/.test(text)) problems.push(`${f} calls a stand-in word list`);
  }
  return { problems, owed: list.filter((e) => e.class.startsWith("owed")) };
}
if (process.argv[1]?.endsWith("check-no-word-decisions.mjs")) {
  const out = checkWords();
  console.log(`Word matching reviewed. Owed by a later version: ${out.owed.map((e) => `${e.file} (${e.class})`).join(", ")}`);
  for (const p of out.problems) console.log(`PROBLEM: ${p}`);
  process.exit(out.problems.length ? 1 : 0);
}
