// Every name a browser or plain Node script imports from a local file must be exported there. TypeScript does not read
// these files, and one missing name stops the whole page from starting.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";

const files = [];
const walk = (d) => { for (const n of readdirSync(d)) { if (n === "node_modules") continue; const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else if (/\.m?js$/.test(n)) files.push(p); } };
for (const d of ["public", "scripts", "tools", "clients", "examples"]) if (existsSync(d)) walk(d);

const exportsOf = (src) => {
  const names = new Set();
  for (const m of src.matchAll(/^export\s+(?:async\s+)?(?:function\*?|const|let|var|class)\s+([A-Za-z_$][\w$]*)/gm)) names.add(m[1]);
  for (const m of src.matchAll(/^export\s*\{([^}]*)\}/gm)) for (const part of m[1].split(",")) { const n = part.trim().split(/\s+as\s+/).pop(); if (n) names.add(n); }
  return names;
};

let bad = 0, checked = 0;
for (const f of files) {
  const src = readFileSync(f, "utf8");
  for (const m of src.matchAll(/^import\s+(?:[A-Za-z_$][\w$]*\s*,\s*)?\{([^}]*)\}\s*from\s*["']([^"']+)["']/gm)) {
    const spec = m[2];
    if (!spec.startsWith(".") && !(f.startsWith("public") && spec.startsWith("/"))) continue;
    const target = spec.startsWith("/") ? join("public", spec) : join(dirname(f), spec);
    if (!/\.m?js$/.test(target)) continue;
    if (!existsSync(target)) { console.error(`${f}: imports a file that is not there: ${spec}`); bad++; continue; }
    const have = exportsOf(readFileSync(target, "utf8"));
    for (const part of m[1].split(",")) { const name = part.trim().split(/\s+as\s+/)[0]; if (!name) continue; checked++; if (!have.has(name)) { console.error(`${f}: imports "${name}" from ${spec}, which does not export it`); bad++; } }
  }
}
console.log(`${checked} imported names checked across ${files.length} script files; ${bad} problem(s).`);
process.exit(bad ? 1 : 0);
