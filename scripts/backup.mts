// Write a backup of the whole install to one file.
//   INBOX_DATA_DIR=./data npx tsx scripts/backup.mts backups/inbox-2027-10-01.jsonl.gz        (built-in database: stop the server first)
//   DATABASE_URL=postgres://... npx tsx scripts/backup.mts backups/inbox-2027-10-01.jsonl.gz    (Postgres server: can run while the desk is in use)
// The file holds everything, in the clear. Keep it as carefully as the database.
import { mkdirSync } from "node:fs";
import path from "node:path";
const file = process.argv[2];
if (!file) { console.log("Usage: npx tsx scripts/backup.mts <file to write>"); process.exit(1); }
if (!process.env.INBOX_DATA_DIR && !process.env.DATABASE_URL) { console.log("Set INBOX_DATA_DIR (the built-in database's folder) or DATABASE_URL (a Postgres server)."); process.exit(1); }
process.env.INBOX_SECRET ||= "not-needed-to-copy-rows";
mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
const { openDb, closeDb } = await import("../src/server/db");
const { backupTo } = await import("../src/server/backup");
await openDb();
const out = await backupTo(file);
await closeDb();
console.log(`Backed up ${out.rows} rows from ${Object.keys(out.tables).length} tables (database step ${out.step}) to ${file}`);
console.log("This file holds customer messages and addresses in the clear. Store it somewhere only you can read.");
process.exit(0);
