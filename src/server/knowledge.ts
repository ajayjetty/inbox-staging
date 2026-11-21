/**
 * The knowledge base and the search over it. The answerer may only say what a live article says.
 *
 * Search is by words, done in Postgres: each article is cut into passages, each passage is indexed with Postgres
 * full-text search (English stemming, so "returning" finds "returns"), and candidates are scored by how much of the
 * question they cover. Below MIN_SCORE the answerer says it does not know. Meaning search (vectors) is optional and
 * lives in embeddings.ts.
 */
import { withAccount, type Q } from "./db";
import { ENV } from "./env";

export type Passage = { articleId: number; title: string; passage: string; score: number; passageId?: number };

export function passagesOf(body: string): string[] {
  return body.split(/\n\s*\n/).map((p) => p.replace(/\s+/g, " ").trim()).filter(Boolean);
}

/** The least score an answer needs. Below it the answerer says it does not know. */
export const MIN_SCORE = 0.5;

/** The word stems Postgres makes of each text (stop words dropped). One query for many texts. */
export async function lexemesOf(q: Q, texts: string[]): Promise<string[][]> {
  if (!texts.length) return [];
  const rows = (await q.query<{ i: number; lex: string[] }>(
    `SELECT s.i::int AS i, tsvector_to_array(to_tsvector('english', s.t)) AS lex FROM unnest($1::text[]) WITH ORDINALITY AS s(t, i) ORDER BY s.i`, [texts])).rows;
  return rows.map((r) => r.lex ?? []);
}

function cover(qs: string[], inPassage: Set<string>, inTitle: Set<string>): number {
  if (!qs.length) return 0;
  let hit = 0;
  for (const w of qs) hit += inPassage.has(w) ? 1 : inTitle.has(w) ? 0.75 : 0;
  // A question of two meaningful words must match on both. One shared common word ("bike") is not an answer.
  if (qs.length === 2 && hit < 2) return (hit / 2) * 0.9;
  return hit / qs.length;
}

/**
 * How well a passage covers a question, from 0 to 1, given word stems. A long message is scored sentence by sentence
 * and the best sentence counts, so "Hello, I bought a helmet last week. Can I return it?" is judged on the question in it.
 */
export function scoreLexemes(sentences: string[][], whole: string[], passage: string[], title: string[]): number {
  const inPassage = new Set(passage), inTitle = new Set(title);
  const all = cover(whole, inPassage, inTitle);
  let best = all;
  for (const s of sentences) if (s.length) best = Math.max(best, cover(s, inPassage, inTitle));
  // The whole message breaks ties between passages that answer one sentence equally well.
  return Math.min(1, best + all / 100);
}

export function sentencesOf(text: string): string[] {
  return text.split(/[.?!\n]+/).map((s) => s.trim()).filter(Boolean);
}

export async function searchIn(q: Q, question: string, limit = 3): Promise<Passage[]> {
  const sentences = sentencesOf(question).slice(0, 20);
  const lex = await lexemesOf(q, [question, ...sentences]);
  const whole = lex[0] ?? [];
  if (!whole.length) return [];
  // Any passage (or title) of a live article that holds at least one of the question's words is a candidate.
  const rows = (await q.query<{ id: number; article_id: number; title: string; body: string; lex: string[]; tlex: string[] }>(`
    SELECT p.id, p.article_id, a.title, p.body, tsvector_to_array(p.tsv) AS lex, tsvector_to_array(to_tsvector('english', a.title)) AS tlex
    FROM passages p JOIN articles a ON a.id = p.article_id
    WHERE a.state = 'live' AND (tsvector_to_array(p.tsv) && $1::text[] OR tsvector_to_array(to_tsvector('english', a.title)) && $1::text[])
    LIMIT 500`, [whole])).rows;
  return rows.map((r) => ({ articleId: r.article_id, title: r.title, passage: r.body, passageId: r.id, score: scoreLexemes(lex.slice(1), whole, r.lex ?? [], r.tlex ?? []) }))
    .filter((p) => p.score > 0).sort((x, y) => y.score - x.score || x.passageId! - y.passageId!).slice(0, limit);
}

export async function search(accountId: number, question: string, limit = 3): Promise<Passage[]> {
  return withAccount(accountId, (q) => searchIn(q, question, limit));
}

export async function listArticles(accountId: number) {
  return (await withAccount(accountId, (q) => q.query(`SELECT id, title, body, state, version, source, updated_at FROM articles ORDER BY id`))).rows;
}

export type ArticleInput = { id?: number; title: string; body: string; state?: "draft" | "live"; source?: string | null };

/** Save an article. Every save keeps the version before it, and rebuilds the passages the search reads. */
export async function saveArticle(accountId: number, a: ArticleInput, savedBy = "system"): Promise<number> {
  const title = String(a.title ?? "").trim().slice(0, 200), body = String(a.body ?? "").trim().slice(0, 200_000), state = a.state === "draft" ? "draft" : "live";
  if (!title || !body) throw new Error("An article needs a title and a body.");
  return withAccount(accountId, async (q) => {
    let id: number, version: number;
    if (a.id) {
      const row = (await q.query<{ id: number; version: number }>(`UPDATE articles SET title = $2, body = $3, state = $4, version = version + 1, updated_at = now() WHERE id = $1 RETURNING id, version`, [a.id, title, body, state])).rows[0];
      if (!row) throw new Error("There is no such article.");
      ({ id, version } = row);
    } else {
      ({ id, version } = (await q.query<{ id: number; version: number }>(`INSERT INTO articles (account_id, title, body, state, source) VALUES ($1,$2,$3,$4,$5) RETURNING id, version`, [accountId, title, body, state, a.source ?? null])).rows[0]);
    }
    await q.query(`INSERT INTO article_versions (account_id, article_id, version, title, body, state, saved_by) VALUES ($1,$2,$3,$4,$5,$6,$7)`, [accountId, id, version, title, body, state, savedBy]);
    await q.query(`DELETE FROM passages WHERE article_id = $1`, [id]);
    const parts = passagesOf(body);
    for (let i = 0; i < parts.length; i++) await q.query(`INSERT INTO passages (account_id, article_id, ord, body) VALUES ($1,$2,$3,$4)`, [accountId, id, i, parts[i]]);
    return id;
  }).then(async (id) => {
    // With meaning search on, new passages get their vectors now. A failure here never fails the save.
    if (ENV.embeddingsUrl) await (await import("./embeddings")).embedMissing(accountId);
    return id;
  });
}

export async function versionsOf(accountId: number, articleId: number) {
  return (await withAccount(accountId, (q) => q.query(`SELECT version, title, body, state, saved_by, saved_at FROM article_versions WHERE article_id = $1 ORDER BY version DESC`, [articleId]))).rows;
}

/** Bring an old version back. It is saved as a new version, so nothing is lost and the history stays in order. */
export async function restoreVersion(accountId: number, articleId: number, version: number, savedBy: string): Promise<number | null> {
  const v = (await withAccount(accountId, (q) => q.query(`SELECT title, body, state FROM article_versions WHERE article_id = $1 AND version = $2`, [articleId, version]))).rows[0];
  if (!v) return null;
  await saveArticle(accountId, { id: articleId, title: v.title, body: v.body, state: v.state }, savedBy);
  return (await withAccount(accountId, (q) => q.query<{ version: number }>(`SELECT version FROM articles WHERE id = $1`, [articleId]))).rows[0].version;
}

/** Live articles for the public help page, with an optional word search. Drafts are never returned. */
export async function publicArticles(accountId: number, words?: string) {
  if (words?.trim()) {
    const found = await withAccount(accountId, (q) => searchIn(q, words, 50));
    const ids = [...new Set(found.map((p) => p.articleId))];
    if (!ids.length) return [];
    const rows = (await withAccount(accountId, (q) => q.query(`SELECT id, title, body, updated_at FROM articles WHERE state = 'live' AND id = ANY($1::int[])`, [ids]))).rows;
    return ids.map((id) => rows.find((r) => r.id === id)).filter(Boolean);
  }
  return (await withAccount(accountId, (q) => q.query(`SELECT id, title, body, updated_at FROM articles WHERE state = 'live' ORDER BY title`))).rows;
}
