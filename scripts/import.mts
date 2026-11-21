// Import history from another desk into one account, in the database set by INBOX_DATA_DIR.
//   INBOX_DATA_DIR=./data npx tsx scripts/import.mts zendesk export.json admin@your-company.example [--dry-run] [--own help@your-company.example,sales@your-company.example]
// Sources: zendesk, intercom, chatwoot, mbox. It sends nothing. Stop the server first.
import { readFileSync } from "node:fs";
const args = process.argv.slice(2), dry = args.includes("--dry-run"), ownAt = args.indexOf("--own");
const own = ownAt >= 0 ? String(args[ownAt + 1] ?? "").split(",") : [];
const [source, file, email] = args.filter((a, i) => !a.startsWith("--") && (ownAt < 0 || i !== ownAt + 1));
const { IMPORT_SOURCES, parseExport, importHistory } = await import("../src/server/importers");
if (!source || !file || !email || !(IMPORT_SOURCES as readonly string[]).includes(source)) { console.log(`Usage: INBOX_DATA_DIR=<folder> npx tsx scripts/import.mts <${IMPORT_SOURCES.join("|")}> <file> <email of an admin on the account> [--dry-run] [--own a@x,b@x]`); process.exit(1); }
if (!process.env.INBOX_DATA_DIR) { console.log("Set INBOX_DATA_DIR to the folder that holds the database."); process.exit(1); }
const parsed = await parseExport(source as any, readFileSync(file, "utf8"), { ownAddresses: own });
console.log(`Read ${parsed.tickets.length} ticket(s) with ${parsed.tickets.reduce((n, t) => n + t.messages.filter((m) => m.from !== "note").length, 0)} message(s) and ${parsed.tickets.reduce((n, t) => n + t.messages.filter((m) => m.from === "note").length, 0)} internal note(s).`);
for (const p of parsed.problems) console.log(`Note: ${p}`);
if (dry) { console.log("Dry run: nothing was written."); process.exit(0); }
const { openDb, sys } = await import("../src/server/db");
await openDb();
const u = (await sys((q) => q.query(`SELECT u.id, u.account_id, u.name, u.email, u.role, a.name AS account_name, a.text_line FROM users u JOIN accounts a ON a.id = u.account_id WHERE lower(u.email) = lower($1) AND u.active`, [email]))).rows[0] as any;
if (!u) { console.log(`Nobody with the email ${email} was found.`); process.exit(1); }
if (!["owner", "admin"].includes(u.role)) { console.log(`${email} is not an admin or owner of ${u.account_name}.`); process.exit(1); }
const out = await importHistory({ userId: u.id, accountId: u.account_id, name: u.name, email: u.email, role: u.role, accountName: u.account_name, textLine: u.text_line }, source as any, parsed);
console.log(`Filed into ${u.account_name}: ${out.tickets} ticket(s), ${out.messages} message(s), ${out.notes} internal note(s), ${out.customers} new customer(s). Already there from an earlier run: ${out.alreadyThere}. Nothing was sent to anyone.`);
process.exit(0);
