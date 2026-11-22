// QUALITY.md A2 (boundaries), A6 (one way to do each thing), K3 (no unreviewed deletes), B3 (no unreviewed JSON columns).
import { readdirSync, readFileSync } from "node:fs";
const ONE_WRITER = { messages: ["conversations.ts", "importers.ts"], audit: ["audit.ts"], sent_messages: ["sendLedger.ts"], outbox: ["carriers.ts"] };
const JSON_OK = new Set(["payload","result","fields","verified_identity","handoff","suggestion","media","headers","attachments","detail","hours","conditions","actions","input","inputs","blanks","links","synonyms","erased_snapshot"]);
export function checkRules(dir = "src/server", deletes = JSON.parse(readFileSync("quality/reviewed-deletes.json", "utf8"))) {
  const problems = [];
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".ts"))) {
    const t = readFileSync(`${dir}/${f}`, "utf8");
    if (/from "\.\.\/\.\.\/(examples|tools|clients|scripts|tests)/.test(t)) problems.push(`A2: ${f} imports from outside the core`);
    if (f !== "model.ts" && /api\.anthropic\.com|\/chat\/completions/.test(t)) problems.push(`A6: ${f} calls a model directly; only model.ts may`);
    for (const [table, ok] of Object.entries(ONE_WRITER)) if (new RegExp(`INSERT INTO ${table} `).test(t) && !ok.includes(f)) problems.push(`A6: ${f} writes ${table} directly`);
    for (const m of t.matchAll(/DELETE FROM ([a-z_]+)/gi)) if (!deletes[m[1]]) problems.push(`K3: ${f} deletes from ${m[1]}, which is not on the reviewed list`);
    if (f === "schema.ts" || f === "migrations.ts") for (const m of t.matchAll(/\b([a-z_]+) jsonb\b/g)) if (!JSON_OK.has(m[1])) problems.push(`B3: JSON column ${m[1]} is not reviewed`);
  }
  return problems;
}
if (process.argv[1]?.endsWith("check-rules.mjs")) { const p = checkRules(); console.log(p.length ? p.join("\n") : "Boundaries, single paths, deletes and JSON columns: all reviewed."); process.exit(p.length ? 1 : 0); }
