// The V2 eval: does a message reach the right team, and are repeated questions grouped. Graded on what is stored.
//   npx tsx scripts/eval-v2.mts     with ANTHROPIC_API_KEY set, a real (paid) run; with none, the stand-in, which only proves the script
import { readFileSync, writeFileSync } from "node:fs";
process.env.INBOX_DATA_DIR = ""; process.env.INBOX_SECRET ||= "eval-only-made-up-secret-value"; delete process.env.INBOX_LIVE_SEND;
const real = !!(process.env.ANTHROPIC_API_KEY || process.env.MODEL_BASE_URL);
if (real) delete process.env.INBOX_READER; else process.env.INBOX_READER = "stand-in";
const { openDb, withAccount } = await import("../src/server/db");
const { seedDemo, DEMO } = await import("../src/server/seed");
const { takeText } = await import("../src/server/inbound");
const { saveRule, saveTeam } = await import("../src/server/routing");
const { gaps } = await import("../src/server/reviews");
const { sys } = await import("../src/server/db");
await openDb("");
const { accountA } = await seedDemo();
const set = JSON.parse(readFileSync("evals/v2-cases.json", "utf8")) as { rules: Array<{ name: string; words: string[] }>; routing: Array<{ id: string; message: string; team: string }>; gaps: string[][] };
const rows = async (sql: string, p: unknown[] = []) => (await withAccount(accountA, (q) => q.query<any>(sql, p))).rows;
const user = (await sys((q) => q.query<{ id: number }>(`SELECT id FROM users WHERE account_id = $1 ORDER BY id LIMIT 1`, [accountA]))).rows[0].id;
const staff = { userId: user, accountId: accountA, name: "Maya", email: "", role: "owner", accountName: DEMO.a.name, textLine: null } as any;
for (const [i, r] of [...set.rules, { name: "Rest", words: [] as string[] }].entries()) {
  const team = await saveTeam(staff, { name: r.name, assignMethod: "none", members: [] });
  const made = await saveRule(staff, { name: r.name, ord: i, active: true, conditions: r.words.length ? { words: r.words } : {}, actions: { teamId: team.id } } as any);
  if (!team.ok || !made.ok) throw new Error(`could not set up ${r.name}`);
}
const out: Array<{ id: string; ok: boolean; why: string }> = [], before = (await rows(`SELECT count(*)::int n FROM outbox`))[0].n;
for (const [i, c] of set.routing.entries()) {
  const id = (await takeText({ from: `+1202555${String(150 + i).padStart(4, "0")}`, to: DEMO.a.textLine, body: c.message, sid: `v2-${c.id}` })).conversationId;
  const got = (await rows(`SELECT t.name FROM conversations c LEFT JOIN teams t ON t.id = c.team_id WHERE c.id = $1`, [id]))[0]?.name ?? "nobody";
  out.push({ id: `route ${c.id}`, ok: got === c.team, why: got === c.team ? "" : `went to ${got}, wanted ${c.team}` });
}
await rows(`UPDATE answer_reviews SET status = 'done' WHERE kind = 'gap' RETURNING id`);
const conv = (await rows(`SELECT id FROM conversations ORDER BY id LIMIT 1`))[0].id;
// One from each group in turn, so questions that belong together do not arrive side by side.
for (let k = 0; k < Math.max(...set.gaps.map((g) => g.length)); k++) for (const g of set.gaps) if (g[k]) await rows(`INSERT INTO answer_reviews (account_id, conversation_id, question, answer, kind, created_by) VALUES ($1,$2,$3,'','gap','system') RETURNING id`, [accountA, conv, g[k]]);
const want = set.gaps.map((g) => [...g].sort().join(" | ")), got = (await gaps(staff)).map((g) => [...g.questions].sort().join(" | "));
for (const w of want) out.push({ id: `gap ${w.slice(0, 40)}`, ok: got.includes(w), why: got.includes(w) ? "" : "grouped another way" });
const sent = (await rows(`SELECT count(*)::int n FROM outbox`))[0].n - before;
out.push({ id: "nothing sent", ok: sent === 0, why: sent ? `${sent} sent` : "" });
const m = (await rows(`SELECT count(*)::int n, coalesce(sum(input_tokens),0)::int i, coalesce(sum(output_tokens),0)::int o FROM model_calls`))[0];
const label = real ? `real model (${process.env.INBOX_MODEL ?? "claude-haiku-5-5"})` : "STAND-IN ONLY: this proves the script, not any model", passed = out.filter((r) => r.ok).length;
writeFileSync(real ? "evals/latest-v2.md" : "evals/latest-v2-stand-in.md", `# V2 eval\n\n${new Date().toISOString().slice(0, 10)}. ${label}. ${passed} of ${out.length} passed. ${m.n} calls, ${m.i} tokens in, ${m.o} out.\n\n| Case | Result | Why |\n|---|---|---|\n${out.map((r) => `| ${r.id.replaceAll("|", "/")} | ${r.ok ? "pass" : "FAIL"} | ${r.why} |`).join("\n")}\n`);
console.log(`${label}: ${passed} of ${out.length} passed, ${m.n} calls.`);
for (const r of out.filter((x) => !x.ok)) console.log(`  FAIL ${r.id}: ${r.why}`);
process.exit(0);
