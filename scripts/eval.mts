// Scores the answerer against the fixed question set in docs/eval/questions.json and writes docs/eval/latest.md.
//   npm run eval
// It runs on the made-up demo data with whatever model and search are set up. With nothing set it measures word
// search and the stand-in model, with no key and no network. The numbers it prints are measured by this run.
import { readFileSync, writeFileSync } from "node:fs";

process.env.INBOX_SECRET ||= "eval-secret";
process.env.INBOX_DATA_DIR = "";
const { openDb } = await import("../src/server/db");
const { seedDemo } = await import("../src/server/seed");
const { search } = await import("../src/server/knowledge");
const { answerFrom } = await import("../src/server/answerer");
const { modelName } = await import("../src/server/model");
const { meaningSearchOn, embedMissing } = await import("../src/server/embeddings");

await openDb("");
const { accountA } = await seedDemo();
await embedMissing(accountA);
const account = { id: accountA, name: "Harbor Bikes" };
const set = JSON.parse(readFileSync("docs/eval/questions.json", "utf8")) as { questions: Array<{ q: string; want: string | null }> };

type Row = { q: string; want: string | null; got: string | null; verdict: string };
const rows: Row[] = [];
for (const { q, want } of set.questions) {
  const found = await answerFrom(account, "chat", q, [{ role: "user", content: q }], await search(accountA, q));
  const got = found.answer.knew && found.source ? found.source.title : null;
  const verdict = got === want ? (want ? "right article" : "rightly said it does not know")
    : got == null ? "said it does not know, but an article covers it"
      : want == null ? "ANSWERED WHEN NO ARTICLE COVERS IT" : "ANSWERED FROM THE WRONG ARTICLE";
  rows.push({ q, want, got, verdict });
}
const count = (v: string) => rows.filter((r) => r.verdict === v).length;
const total = rows.length, right = count("right article") + count("rightly said it does not know");
const wrongAnswers = count("ANSWERED WHEN NO ARTICLE COVERS IT") + count("ANSWERED FROM THE WRONG ARTICLE");
const missed = count("said it does not know, but an article covers it");
const answerable = rows.filter((r) => r.want).length;

const lines = [
  "# Answer score",
  "",
  `Measured by \`npm run eval\` on ${new Date().toISOString().slice(0, 10)}. Model: ${modelName()}. Search: ${meaningSearchOn() ? "words and meaning" : "words only"}.`,
  "",
  "The set is 40 questions about the made-up demo shop (`docs/eval/questions.json`). It is small and written by the people who wrote the code, so read the score as a regression check, not as a claim about real customers.",
  "",
  "| | Count |",
  "|---|---|",
  `| Questions | ${total} |`,
  `| Right (right article, or rightly said it does not know) | ${right} |`,
  `| Wrong answers given to a visitor | ${wrongAnswers} |`,
  `| Said "I do not know" although an article covers it | ${missed} of ${answerable} answerable |`,
  "",
  "A wrong answer is the costly kind of mistake. A missed answer costs a person's time: the chat hands off.",
  "",
  "| Question | Should come from | Came from | Result |",
  "|---|---|---|---|",
  ...rows.map((r) => `| ${r.q.replace(/\|/g, "/")} | ${r.want ?? "(nothing)"} | ${r.got ?? "(said it does not know)"} | ${r.verdict} |`),
  "",
];
if (!process.env.INBOX_EVAL_NO_WRITE) writeFileSync("docs/eval/latest.md", lines.join("\n"));
console.log(`Score: ${right} of ${total} right. Wrong answers given: ${wrongAnswers}. Missed (handed to a person): ${missed} of ${answerable} answerable.`);
console.log("Written to docs/eval/latest.md");
process.exit(wrongAnswers > 0 && process.argv.includes("--strict") ? 1 : 0);
