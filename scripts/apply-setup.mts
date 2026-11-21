// Apply a setup file to an account in the database set by INBOX_DATA_DIR.
//   npx tsx scripts/apply-setup.mts examples/two-teams/setup.json maya@harborbikes.example
// It changes settings, teams and rules only. It sends nothing and touches no conversation.
import { readFileSync } from "node:fs";
import path from "node:path";
const [file, email] = process.argv.slice(2);
if (!file || !email) { console.log("Usage: npx tsx scripts/apply-setup.mts <setup.json> <email of a person on the account>"); process.exit(1); }
if (!process.env.INBOX_DATA_DIR) { console.log("Set INBOX_DATA_DIR to the folder of the database to change. (The demo keeps its data in memory, so there is nothing to apply this to.)"); process.exit(1); }
const { openDb, sys } = await import("../src/server/db");
const { applySetup } = await import("../src/server/setupFile");
await openDb();
const u = (await sys((q) => q.query(`SELECT u.id, u.account_id, u.name, u.email, u.role, a.name AS account_name, a.text_line FROM users u JOIN accounts a ON a.id = u.account_id WHERE lower(u.email) = lower($1)`, [email]))).rows[0];
if (!u) { console.log(`Nobody with the email ${email} was found.`); process.exit(1); }
const out = await applySetup({ userId: u.id, accountId: u.account_id, name: u.name, email: u.email, role: u.role, accountName: u.account_name, textLine: u.text_line }, JSON.parse(readFileSync(file, "utf8")), path.dirname(file));
console.log(`Applied to ${u.account_name}: ${out.teams} team(s), ${out.rules} rule(s).`);
for (const p of out.problems) console.log(`Problem: ${p}`);
process.exit(out.problems.length ? 1 : 0);
