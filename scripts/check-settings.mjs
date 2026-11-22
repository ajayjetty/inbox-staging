// QUALITY.md L4: every setting the code reads is in .env.example, and every setting there is read by the code.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
const TEST_ONLY = new Set(["INBOX_TEST_PLAIN_MAIL", "INBOX_TEST_PRIVATE_TARGETS"]);
const code = execFileSync("git", ["grep", "-hoE", `process\\.env\\.[A-Z][A-Z0-9_]+|[^a-zA-Z]e\\("[A-Z][A-Z0-9_]+"\\)|setting\\("[A-Z][A-Z0-9_]+"`, "--", "src"], { encoding: "utf8" });
const read = new Set([...code.matchAll(/[A-Z][A-Z0-9_]{2,}/g)].map((m) => m[0]).filter((n) => !TEST_ONLY.has(n)));
const listed = new Set([...readFileSync(".env.example", "utf8").matchAll(/^#?\s*([A-Z][A-Z0-9_]+)=/gm)].map((m) => m[1]));
const problems = [...[...read].filter((n) => !listed.has(n)).map((n) => `read by the code, not in .env.example: ${n}`), ...[...listed].filter((n) => !read.has(n) && n !== "POSTGRES_PASSWORD").map((n) => `in .env.example, not read by the code: ${n}`)];
console.log(problems.length ? problems.join("\n") : `${read.size} settings, all documented.`);
process.exit(problems.length ? 1 : 0);
