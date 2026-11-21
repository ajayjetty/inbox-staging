// Load a complete example desk into an account, in the database set by INBOX_DATA_DIR or DATABASE_URL.
//   INBOX_DATA_DIR=./data npx tsx scripts/load-example.mts shop owner@your-company.example
// Examples: shop, software, service (see examples/desks). It files a few made-up conversations and sends nothing.
const [name, email] = process.argv.slice(2);
const { EXAMPLE_DESKS, loadExampleDesk } = await import("../src/server/exampleDesk");
if (!name || !email || !(EXAMPLE_DESKS as readonly string[]).includes(name)) { console.log(`Usage: INBOX_DATA_DIR=<folder> npx tsx scripts/load-example.mts <${EXAMPLE_DESKS.join("|")}> <email of an owner or admin on the account>`); process.exit(1); }
if (!process.env.INBOX_DATA_DIR && !process.env.DATABASE_URL) { console.log("Set INBOX_DATA_DIR (the built-in database's folder) or DATABASE_URL (a Postgres server)."); process.exit(1); }
const { openDb, sys, closeDb } = await import("../src/server/db");
await openDb();
const u = (await sys((q) => q.query(`SELECT u.id, u.account_id, u.name, u.email, u.role, a.name AS account_name, a.text_line FROM users u JOIN accounts a ON a.id = u.account_id WHERE lower(u.email) = lower($1) AND u.active`, [email]))).rows[0] as any;
if (!u) { console.log(`Nobody with the email ${email} was found.`); process.exit(1); }
if (!["owner", "admin"].includes(u.role)) { console.log(`${email} is not an admin or owner of ${u.account_name}.`); process.exit(1); }
const out = await loadExampleDesk({ userId: u.id, accountId: u.account_id, name: u.name, email: u.email, role: u.role, accountName: u.account_name, textLine: u.text_line }, name as any);
await closeDb();
if (!out.ok) { console.log(`Not loaded: ${out.why}`); process.exit(1); }
console.log(`Loaded the ${name} example into ${u.account_name}: ${out.teams} teams, ${out.rules} routing rules, ${out.articles} articles, ${out.savedReplies} saved replies, ${out.conversations} made-up conversations. Nothing was sent.`);
for (const p of out.problems) console.log(`Problem: ${p}`);
process.exit(0);
