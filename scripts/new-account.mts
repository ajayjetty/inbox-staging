// Make a new, empty account with one owner, in the database set by INBOX_DATA_DIR.
//   INBOX_DATA_DIR=./data npx tsx scripts/new-account.mts "Client name" owner@client.example "Owner name"
// A first password is made and printed once. The owner changes it after signing in (People and security).
// Stop the server first: the built-in database is opened by one process at a time.
import crypto from "node:crypto";
const [name, email, ownerName] = process.argv.slice(2);
if (!name || !email || !ownerName) { console.log('Usage: INBOX_DATA_DIR=<folder> npx tsx scripts/new-account.mts "<account name>" <owner email> "<owner name>"'); process.exit(1); }
if (!process.env.INBOX_DATA_DIR) { console.log("Set INBOX_DATA_DIR to the folder that holds the database. Without it the data is kept in memory and is gone when this command ends."); process.exit(1); }
if (!process.env.INBOX_SECRET) { console.log("Set INBOX_SECRET to the same value the server runs with, so the forwarding address printed here is the right one."); process.exit(1); }
const { openDb } = await import("../src/server/db");
const { createAccount } = await import("../src/server/people");
const { inboxAddressFor } = await import("../src/server/emailAddress");
await openDb();
const password = crypto.randomBytes(12).toString("base64url");
const out = await createAccount({ name, ownerEmail: email, ownerName, password });
if (!out.ok) { console.log(`Not created: ${out.why}`); process.exit(1); }
console.log([
  `Created account ${out.accountId}: ${name}`,
  `  Owner sign-in     ${email}`,
  `  First password    ${password}   (shown once; change it after signing in)`,
  `  Chat key          ${out.chatKey}   (public; goes in the website's chat script)`,
  `  Forwarding        ${inboxAddressFor({ id: out.accountId!, name })}`,
  "Nothing was sent to anyone. Start the server again and hand the sign-in to the owner yourself.",
].join("\n"));
process.exit(0);
