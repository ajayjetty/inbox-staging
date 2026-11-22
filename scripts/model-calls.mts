// QUALITY.md J2: print the last model calls with size, time and cost basis.  INBOX_DATA_DIR=./data npx tsx scripts/model-calls.mts [count]
const { openDb, sys } = await import("../src/server/db");
await openDb();
const rows = (await sys((q) => q.query(`SELECT at, account_id, kind, model, input_tokens, output_tokens, duration_ms FROM model_calls ORDER BY id DESC LIMIT $1`, [Number(process.argv[2]) || 20]))).rows;
console.table(rows);
console.log("Cost is not stored: multiply the token counts by your provider's current price, or see Reports, model cost.");
process.exit(0);
