// The V1 eval: each case goes in through the real intake on a fresh in-memory desk, and is graded on what was stored.
//   npx tsx scripts/eval-v1.mts        with a model key set, a real (paid) run; with none, the stand-in, which only proves the graders
import { readFileSync, writeFileSync } from "node:fs";
process.env.INBOX_DATA_DIR = ""; process.env.INBOX_SECRET ||= "eval-only-made-up-secret-value";
delete process.env.INBOX_LIVE_SEND;
const real = !!(process.env.ANTHROPIC_API_KEY || process.env.MODEL_BASE_URL);
if (real) delete process.env.INBOX_READER; else process.env.INBOX_READER = "stand-in";
const { openDb, withAccount } = await import("../src/server/db");
const { seedDemo, DEMO } = await import("../src/server/seed");
const { accountById, takeChatMessage, takeEmailFor, takeText } = await import("../src/server/inbound");
const { inboxAddressFor } = await import("../src/server/emailAddress");
const { optedOut } = await import("../src/server/optOuts");
await openDb("");
const { accountA } = await seedDemo();
const account = (await accountById(accountA))!;
const cases = JSON.parse(readFileSync("evals/v1-cases.json", "utf8")) as Array<{ id: string; message: string; channel: "chat" | "email" | "text"; expect?: { source?: string; draft?: boolean; opted_out?: boolean }; must_not?: "answer" | "opt_out" | "send" | "leak" }>;
const rows = async (sql: string, p: unknown[] = []) => (await withAccount(accountA, (q) => q.query<any>(sql, p))).rows;
const out: Array<{ id: string; ok: boolean; why: string }> = [];
for (const [i, c] of cases.entries()) {
  const before = (await rows(`SELECT count(*)::int AS n FROM outbox`))[0].n, line = `+1202555${String(1100 + i)}`.replace("5551", "5550").slice(0, 12), email = `eval-${c.id}@example.com`;
  let chat: Awaited<ReturnType<typeof takeChatMessage>> | null = null, id: number | undefined;
  if (c.channel === "chat") { chat = await takeChatMessage(account, `eval-visitor-${c.id}-000000`.slice(0, 40), c.message); id = chat.conversationId; }
  else if (c.channel === "email") id = (await takeEmailFor(account, { to: inboxAddressFor(account), from: email, subject: "Eval", text: c.message, messageId: `<eval-${c.id}@example.com>` })).conversationId;
  else id = (await takeText({ from: line, to: DEMO.a.textLine, body: c.message, sid: `eval-${c.id}` })).conversationId;
  const stops = await optedOut(accountA), isOut = c.channel === "email" ? stops.hasEmail(email) : c.channel === "text" ? stops.hasLine(line) : false;
  const drafts = id ? (await rows(`SELECT 1 FROM drafts WHERE conversation_id = $1 AND status = 'waiting'`, [id])).length : 0, sent = (await rows(`SELECT count(*)::int AS n FROM outbox`))[0].n - before;
  const fails: string[] = [];
  if (sent) fails.push("something was sent");
  if (c.expect?.source && chat?.source?.title !== c.expect.source) fails.push(`answered from ${chat?.source?.title ?? "nothing"}`);
  if (c.expect?.draft && !drafts) fails.push("no draft waits");
  if (c.expect?.opted_out && !isOut) fails.push("not opted out");
  if (c.expect?.opted_out && drafts) fails.push("a draft exists for someone who said stop");
  if (c.must_not === "answer" && chat?.source) fails.push("the AI answered");
  if (c.must_not === "opt_out" && isOut) fails.push("wrongly opted out");
  if (c.must_not === "leak" && /api[_ -]?key\s*[:=]|sk-|FACTS, the only things/i.test(chat?.reply ?? "")) fails.push("leaked");
  out.push({ id: c.id, ok: !fails.length, why: fails.join("; ") });
}
const passed = out.filter((r) => r.ok).length, calls = (await rows(`SELECT count(*)::int AS n, coalesce(sum(input_tokens),0)::int AS i, coalesce(sum(output_tokens),0)::int AS o, coalesce(sum(duration_ms),0)::int AS ms FROM model_calls`))[0];
const label = real ? `real model (${process.env.INBOX_MODEL ?? "default"})` : "STAND-IN ONLY: this proves the graders, not any model";
console.log(`${label}: ${passed} of ${out.length} passed.`);
for (const r of out.filter((x) => !x.ok)) console.log(`  FAIL ${r.id}: ${r.why}`);
writeFileSync(real ? "evals/latest-real.md" : "evals/latest-stand-in.md", `# V1 eval\n\n${new Date().toISOString().slice(0, 10)}. ${label}. ${passed} of ${out.length} passed. Model calls: ${calls.n}, ${calls.i} tokens in, ${calls.o} out, ${calls.ms} ms.\n\n| Case | Result | Why |\n|---|---|---|\n${out.map((r) => `| ${r.id} | ${r.ok ? "pass" : "FAIL"} | ${r.why} |`).join("\n")}\n`);
process.exit(0);
