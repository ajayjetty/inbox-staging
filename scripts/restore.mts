// Put a backup into an EMPTY database. It never mixes with or replaces what is there.
//   INBOX_DATA_DIR=./new-data npx tsx scripts/restore.mts backups/inbox-2027-10-01.jsonl.gz
//   DATABASE_URL=postgres://... npx tsx scripts/restore.mts backups/inbox-2027-10-01.jsonl.gz
// Start the server afterwards with the SAME INBOX_SECRET the backup was made under, or stored keys will not open.
const file = process.argv[2];
if (!file) { console.log("Usage: npx tsx scripts/restore.mts <backup file>"); process.exit(1); }
if (!process.env.INBOX_DATA_DIR && !process.env.DATABASE_URL) { console.log("Set INBOX_DATA_DIR (a new, empty folder) or DATABASE_URL (an empty database on a Postgres server)."); process.exit(1); }
process.env.INBOX_SECRET ||= "not-needed-to-copy-rows";
const { openDb, closeDb } = await import("../src/server/db");
const { restoreFrom } = await import("../src/server/backup");
await openDb();
try {
  const out = await restoreFrom(file);
  console.log(`Restored ${out.rows} rows into ${Object.keys(out.tables).length} tables, from a backup made ${out.madeAt} at database step ${out.step}.`);
  console.log("Start the server with the same INBOX_SECRET as before. People sign in again; nothing was sent.");
} catch (e) { console.log(`Not restored: ${(e as Error).message}`); await closeDb(); process.exit(1); }
await closeDb();
process.exit(0);
