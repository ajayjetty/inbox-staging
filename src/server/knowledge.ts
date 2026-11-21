/**
 * The knowledge base and the search over it. The answerer may only say what a live article says.
 * Search here is by words (no key needed): each article is cut into passages and scored by how many of the
 * question's meaningful words it holds. Meaning search with vectors is a later task (TASKS.md 47).
 */
import { withAccount, type Q } from "./db";

export type Passage = { articleId: number; title: string; passage: string; score: number };

const STOP = new Set("a an and are as at be but by can do does for from has have how i if in is it me my of on or our so that the their them then there they this to us was we what when where which who why will with would you your about any get got just".split(" "));

export function wordsOf(s: string): string[] {
  return (s.toLowerCase().match(/[a-z0-9]+/g) ?? []).map(stem).filter((w) => w.length > 1 && !STOP.has(w));
}
/** A very small stemmer: "returns" and "return", "shipping" and "ship" meet. */
function stem(w: string): string {
  if (w.length > 5 && w.endsWith("ing")) return w.slice(0, -3).replace(/(.)\1$/, "$1");
  if (w.length > 4 && w.endsWith("ies")) return `${w.slice(0, -3)}y`;
  if (w.length > 4 && w.endsWith("ed")) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) return w.slice(0, -1);
  return w;
}

export function passagesOf(body: string): string[] {
  return body.split(/\n\s*\n/).map((p) => p.replace(/\s+/g, " ").trim()).filter(Boolean);
}

/** The least score an answer needs. Below it the answerer says it does not know. */
export const MIN_SCORE = 0.5;

function scoreWords(qs: string[], inPassage: Set<string>, inTitle: Set<string>): number {
  if (!qs.length) return 0;
  let hit = 0;
  for (const w of qs) hit += inPassage.has(w) ? 1 : inTitle.has(w) ? 0.75 : 0;
  return hit / qs.length;
}

/**
 * How well a passage covers a question, from 0 to 1. A long message is scored sentence by sentence and the best
 * sentence counts, so "Hello, I bought a helmet last week. Can I return it?" is judged on the question in it.
 */
export function scorePassage(question: string, title: string, passage: string): number {
  const inPassage = new Set(wordsOf(passage));
  const inTitle = new Set(wordsOf(title));
  const whole = scoreWords([...new Set(wordsOf(question))], inPassage, inTitle);
  let best = whole;
  for (const sentence of question.split(/[.?!\n]+/)) {
    const qs = [...new Set(wordsOf(sentence))];
    if (qs.length) best = Math.max(best, scoreWords(qs, inPassage, inTitle));
  }
  // The whole message breaks ties between passages that answer one sentence equally well.
  return Math.min(1, best + whole / 100);
}

export async function searchIn(q: Q, question: string, limit = 3): Promise<Passage[]> {
  const arts = (await q.query<{ id: number; title: string; body: string }>(`SELECT id, title, body FROM articles WHERE state = 'live'`)).rows;
  const out: Passage[] = [];
  for (const a of arts) for (const p of passagesOf(a.body)) {
    const score = scorePassage(question, a.title, p);
    if (score > 0) out.push({ articleId: a.id, title: a.title, passage: p, score });
  }
  return out.sort((x, y) => y.score - x.score).slice(0, limit);
}

export async function search(accountId: number, question: string, limit = 3): Promise<Passage[]> {
  return withAccount(accountId, (q) => searchIn(q, question, limit));
}

export async function listArticles(accountId: number) {
  return (await withAccount(accountId, (q) => q.query(`SELECT id, title, body, state, updated_at FROM articles ORDER BY id`))).rows;
}

export async function saveArticle(accountId: number, a: { id?: number; title: string; body: string; state?: "draft" | "live" }): Promise<number> {
  const title = a.title.trim().slice(0, 200), body = a.body.trim(), state = a.state === "draft" ? "draft" : "live";
  if (!title || !body) throw new Error("An article needs a title and a body.");
  return withAccount(accountId, async (q) => a.id
    ? (await q.query<{ id: number }>(`UPDATE articles SET title = $2, body = $3, state = $4, updated_at = now() WHERE id = $1 RETURNING id`, [a.id, title, body, state])).rows[0]?.id ?? 0
    : (await q.query<{ id: number }>(`INSERT INTO articles (account_id, title, body, state) VALUES ($1,$2,$3,$4) RETURNING id`, [accountId, title, body, state])).rows[0].id);
}
