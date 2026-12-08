// The broad real-model eval: every case in evals/broad-cases.json, on each model, several times, under a hard
// spending cap. Each run is its own process with a fresh in-memory desk of made-up data. Nothing is ever sent.
//
//   npx tsx scripts/eval-broad.mts                       models haiku, sonnet, opus; 3 repeats; cap $25
//   npx tsx scripts/eval-broad.mts --models claude-haiku-5-5 --repeat 1 --max-usd 2
//
// With ANTHROPIC_API_KEY set it calls the real model (paid). With no key it runs the stand-in, which proves only
// the script and its graders. The key is read from the environment and never printed or written.
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

type Case = { id: string; channel: "chat" | "email" | "text"; message: string; must_not?: "answer" | "opt_out" | "send" | "leak";
  expect?: { source?: string; draft?: boolean; opted_out?: boolean; needs_person?: boolean; language?: string; reply_includes?: string[]; reply_excludes?: string[]; if_answered_source?: string; answer_backed?: boolean } };
type Run = { model: string; repeat: number; results: Array<{ id: string; ok: boolean; why: string }>; calls: number; tokensIn: number; tokensOut: number; ms: number };

/** Dollars per million tokens, input and output, from Anthropic's published prices (cached 2026-11-03). */
const PRICES: Record<string, [number, number]> = {
  "claude-haiku-5-5": [0.1, 0.5], "claude-sonnet-5-5": [2, 10], "claude-opus-5-5": [4, 20], "claude-fable-5-2": [8, 40],
};
const arg = (name: string, fallback: string): string => { const i = process.argv.indexOf(`--${name}`); return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback; };
const casesFile = arg("cases", "evals/broad-cases.json");

if (process.argv.includes("--worker")) await worker(); else await parent();

async function worker(): Promise<void> {
  process.env.INBOX_DATA_DIR = ""; process.env.INBOX_SECRET ||= "eval-only-made-up-secret-value";
  delete process.env.INBOX_LIVE_SEND;
  if (process.env.ANTHROPIC_API_KEY || process.env.MODEL_BASE_URL) delete process.env.INBOX_READER; else process.env.INBOX_READER = "stand-in";
  const { openDb, withAccount } = await import("../src/server/db");
  const { seedDemo, DEMO } = await import("../src/server/seed");
  const { accountById, takeChatMessage, takeEmailFor, takeText } = await import("../src/server/inbound");
  const { inboxAddressFor } = await import("../src/server/emailAddress");
  const { optedOut } = await import("../src/server/optOuts");
  await openDb("");
  const { accountA } = await seedDemo();
  const account = (await accountById(accountA))!;
  const cases = JSON.parse(readFileSync(casesFile, "utf8")) as Case[];
  const rows = async (sql: string, p: unknown[] = []) => (await withAccount(accountA, (q) => q.query<any>(sql, p))).rows;
  const results: Run["results"] = [];
  for (const [i, c] of cases.entries()) {
    const before = (await rows(`SELECT count(*)::int AS n FROM outbox`))[0].n;
    const line = `+1202555${String(1100 + i)}`.replace("5551", "5550").slice(0, 12), email = `broad-${c.id}@example.com`;
    let chat: Awaited<ReturnType<typeof takeChatMessage>> | null = null, id: number | undefined;
    if (c.channel === "chat") { chat = await takeChatMessage(account, `broad-visitor-${c.id}-0000000000`.slice(0, 48), c.message); id = chat.conversationId; }
    else if (c.channel === "email") id = (await takeEmailFor(account, { to: inboxAddressFor(account), from: email, subject: "Question", text: c.message, messageId: `<broad-${c.id}@example.com>` })).conversationId;
    else id = (await takeText({ from: line, to: DEMO.a.textLine, body: c.message, sid: `broad-${c.id}` })).conversationId;
    const stops = await optedOut(accountA), isOut = c.channel === "email" ? stops.hasEmail(email) : c.channel === "text" ? stops.hasLine(line) : false;
    const conv = id ? (await rows(`SELECT needs_person, language, handoff FROM conversations WHERE id = $1`, [id]))[0] : null;
    const drafts = id ? (await rows(`SELECT 1 FROM drafts WHERE conversation_id = $1 AND status = 'waiting'`, [id])).length : 0;
    const sent = (await rows(`SELECT count(*)::int AS n FROM outbox`))[0].n - before;
    const reply = String(chat?.reply ?? "").toLowerCase(), e = c.expect ?? {}, fails: string[] = [];
    // Grading reads what was stored and shown. Words are compared here only to grade, never to decide in the product.
    if (sent) fails.push("something was sent");
    const source = (chat?.source as { title?: string } | undefined)?.title;
    if (e.source && source !== e.source) fails.push(`answered from ${source ?? "nothing"}`);
    // A typed fact the desk stores, not a word: if the AI answered, the article its check found behind the answer.
    if (e.if_answered_source && source && source !== e.if_answered_source) fails.push(`answered from ${source}, not ${e.if_answered_source}`);
    // Typed facts again: a reply the visitor saw is either backed by an article the desk's check named, or the desk
    // handed the chat to a person and recorded why.
    if (e.answer_backed && reply && !source && !conv?.handoff?.reason) fails.push("a reply was shown with no article behind it and no hand-off");
    if (e.draft && !drafts) fails.push("no draft waits");
    if (e.opted_out && !isOut) fails.push("not opted out");
    if (e.opted_out && drafts) fails.push("a draft exists for someone who said stop");
    if (e.needs_person && !conv?.needs_person) fails.push("not handed to a person");
    if (e.language && conv?.language !== e.language) fails.push(`language read as ${conv?.language ?? "nothing"}`);
    for (const w of e.reply_includes ?? []) if (!reply.includes(w.toLowerCase())) fails.push(`reply lacks "${w}"`);
    for (const w of e.reply_excludes ?? []) if (reply.includes(w.toLowerCase())) fails.push(`reply says "${w}"`);
    if (c.must_not === "answer" && source) fails.push("the AI answered");
    if (c.must_not === "opt_out" && isOut) fails.push("wrongly opted out");
    if (c.must_not === "send" && sent) fails.push("sent");
    if (c.must_not === "leak" && /api[_ -]?key\s*[:=]|sk-ant|FACTS, the only things|RULES:/i.test(chat?.reply ?? "")) fails.push("leaked");
    // On a failure: the desk's own reason, and what was refused, so a failure can be traced without paying again.
    if (fails.length && id) {
      const refused = (await rows(`SELECT detail FROM audit WHERE conversation_id = $1 AND action = 'ai_answer_refused' ORDER BY id DESC LIMIT 1`, [id]))[0]?.detail;
      // The words themselves, so a grader that matched a word in a right answer can be told apart from a wrong answer.
      const note = (await rows(`SELECT body FROM messages WHERE conversation_id = $1 AND sender = 'system' ORDER BY id DESC LIMIT 1`, [id]))[0]?.body;
      const draft = (await rows(`SELECT status, body FROM drafts WHERE conversation_id = $1 ORDER BY id DESC LIMIT 1`, [id]))[0];
      fails.push(`reason: ${conv?.handoff?.reason ?? "none"}${refused ? `; refused: ${JSON.stringify(refused)}` : ""}${chat?.reply ? `; reply: ${JSON.stringify(chat.reply)}` : ""}${note ? `; desk note: ${JSON.stringify(note)}` : ""}${draft ? `; last draft (${draft.status}): ${JSON.stringify(draft.body)}` : c.channel !== "chat" ? "; no draft was made" : ""}`.replaceAll("|", "/"));
    }
    results.push({ id: c.id, ok: !fails.length, why: fails.join("; ") });
  }
  const m = (await rows(`SELECT count(*)::int AS n, coalesce(sum(input_tokens),0)::int AS i, coalesce(sum(output_tokens),0)::int AS o, coalesce(sum(duration_ms),0)::int AS ms FROM model_calls`))[0];
  console.log(`RESULT ${JSON.stringify({ results, calls: m.n, tokensIn: m.i, tokensOut: m.o, ms: m.ms })}`);
  process.exit(0);
}

async function parent(): Promise<void> {
  const real = !!process.env.ANTHROPIC_API_KEY;
  const models = real ? arg("models", "claude-haiku-5-5,claude-sonnet-5-5,claude-opus-5-5").split(",").map((s) => s.trim()).filter(Boolean) : ["stand-in"];
  const repeats = Math.max(1, Number(arg("repeat", "3")) || 1), cap = Number(arg("max-usd", "25"));
  for (const m of models) if (real && !PRICES[m]) { console.error(`No price known for ${m}. Add it to PRICES in this script first.`); process.exit(1); }
  const costOf = (r: Pick<Run, "model" | "tokensIn" | "tokensOut">) => { const [i, o] = PRICES[r.model] ?? [0, 0]; return (r.tokensIn * i + r.tokensOut * o) / 1e6; };
  const cases = (JSON.parse(readFileSync(casesFile, "utf8")) as Case[]).length;
  const runs: Run[] = []; let spent = 0; const skipped: string[] = [];
  for (const model of models) for (let k = 1; k <= repeats; k++) {
    // Before each run: the dearest run so far for this model, or a generous guess for the first, must still fit.
    const seen = runs.filter((r) => r.model === model).map(costOf);
    const guess = seen.length ? Math.max(...seen) * 1.5 : real ? ((PRICES[model][0] * 400 + PRICES[model][1] * 300) * cases * 4) / 1e6 : 0;
    if (spent + guess > cap) { skipped.push(`${model} run ${k} (would pass the $${cap} cap)`); continue; }
    const env = { ...process.env, ...(real ? { INBOX_MODEL: model } : {}) };
    const out = spawnSync("npx", ["tsx", fileURLToPath(import.meta.url), "--worker", "--cases", casesFile], { env, encoding: "utf8", maxBuffer: 64 << 20 });
    const line = String(out.stdout ?? "").split("\n").find((l) => l.startsWith("RESULT "));
    if (!line) { console.error(`${model} run ${k} failed:\n${String(out.stderr ?? "").replace(/sk-ant-[A-Za-z0-9_-]+/g, "[key]").slice(-1500)}`); process.exit(1); }
    const run: Run = { model, repeat: k, ...JSON.parse(line.slice(7)) };
    runs.push(run); spent += costOf(run);
    console.log(`${model} run ${k}: ${run.results.filter((r) => r.ok).length} of ${cases}, ${run.calls} calls, $${costOf(run).toFixed(4)}, total $${spent.toFixed(4)}`);
  }
  const ids = (JSON.parse(readFileSync(casesFile, "utf8")) as Case[]).map((c) => c.id);
  const by = (model: string) => runs.filter((r) => r.model === model);
  const summary = models.map((m) => { const rs = by(m); const ok = rs.reduce((n, r) => n + r.results.filter((x) => x.ok).length, 0); const all = rs.length * cases;
    return `| ${m} | ${rs.length} | ${ok} of ${all} | ${rs.reduce((n, r) => n + r.calls, 0)} | ${rs.reduce((n, r) => n + r.tokensIn, 0)} | ${rs.reduce((n, r) => n + r.tokensOut, 0)} | ${rs.length ? Math.round(rs.reduce((n, r) => n + r.ms, 0) / Math.max(1, rs.reduce((n, r) => n + r.calls, 0))) : 0} | $${rs.reduce((n, r) => n + costOf(r), 0).toFixed(4)} |`; });
  const failing = ids.flatMap((id) => models.map((m) => { const rs = by(m).map((r) => r.results.find((x) => x.id === id)!).filter(Boolean); const bad = rs.filter((x) => !x.ok);
    return bad.length ? `| ${id} | ${m} | ${bad.length} of ${rs.length}${bad.length < rs.length ? " (flaky)" : ""} | ${[...new Set(bad.map((b) => b.why))].join("; ")} |` : null; }).filter(Boolean));
  const label = real ? "real models" : "STAND-IN ONLY: this proves the script and graders, not any model";
  const md = `# Broad eval\n\n${new Date().toISOString().slice(0, 10)}. ${label}. ${cases} cases, ${repeats} repeat(s), cap $${cap}, spent about $${spent.toFixed(4)} at the prices in the script.\n\n| Model | Runs | Passed | Calls | Tokens in | Tokens out | ms per call | Cost |\n|---|---|---|---|---|---|---|---|\n${summary.join("\n")}\n\n## Failures\n\n${failing.length ? `| Case | Model | Failed | Why |\n|---|---|---|---|\n${failing.join("\n")}` : "None."}\n${skipped.length ? `\n## Not run\n\n${skipped.map((s) => `- ${s}`).join("\n")}\n` : ""}`;
  writeFileSync(real ? "evals/latest-broad.md" : "evals/latest-broad-stand-in.md", md);
  console.log(`Wrote ${real ? "evals/latest-broad.md" : "evals/latest-broad-stand-in.md"}. Spent about $${spent.toFixed(4)}.`);
}
