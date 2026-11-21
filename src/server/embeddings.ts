/**
 * Optional meaning search. When an embeddings server is set, each passage is stored with a vector, and a question
 * can find a passage that uses different words ("money back" finds the article about refunds). It adds to word
 * search; it never replaces it. If the server is not set, or a call fails, search falls back to words.
 */
import { ENV } from "./env";
import { withAccount } from "./db";
import { MIN_SCORE, type Passage } from "./knowledge";

let fetchForTests: typeof fetch | null = null;
export function setEmbeddingsFetchForTests(f: typeof fetch | null): void { fetchForTests = f; }
export const meaningSearchOn = (): boolean => !!ENV.embeddingsUrl;

export async function embed(texts: string[]): Promise<number[][]> {
  if (!texts.length) return [];
  const resp = await (fetchForTests ?? fetch)(`${ENV.embeddingsUrl}/embeddings`, {
    method: "POST", signal: AbortSignal.timeout(30_000),
    headers: { "content-type": "application/json", ...(ENV.embeddingsKey ? { authorization: `Bearer ${ENV.embeddingsKey}` } : {}) },
    body: JSON.stringify({ model: ENV.embeddingsModel, input: texts }),
  });
  if (!resp.ok) throw new Error(`the embeddings server answered ${resp.status}`);
  const data = (await resp.json()) as { data?: Array<{ index?: number; embedding: number[] }> };
  const out = (data.data ?? []).slice().sort((a, b) => (a.index ?? 0) - (b.index ?? 0)).map((d) => d.embedding);
  if (out.length !== texts.length) throw new Error("the embeddings server returned the wrong number of vectors");
  return out;
}

export function cosine(a: number[], b: number[]): number {
  if (!a?.length || a.length !== b?.length) return 0;
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

/** Give every passage of an account that has no vector yet a vector. Called after an article is saved. */
export async function embedMissing(accountId: number): Promise<number> {
  if (!meaningSearchOn()) return 0;
  const rows = (await withAccount(accountId, (q) => q.query<{ id: number; body: string; title: string }>(
    `SELECT p.id, p.body, a.title FROM passages p JOIN articles a ON a.id = p.article_id WHERE p.embedding IS NULL ORDER BY p.id LIMIT 200`))).rows;
  if (!rows.length) return 0;
  try {
    const vectors = await embed(rows.map((r) => `${r.title}. ${r.body}`));
    await withAccount(accountId, async (q) => { for (let i = 0; i < rows.length; i++) await q.query(`UPDATE passages SET embedding = $2 WHERE id = $1`, [rows[i].id, vectors[i]]); });
    return rows.length;
  } catch (e) {
    console.error(`[embeddings] passages could not be embedded, search stays on words: ${(e as Error)?.message}`);
    return 0;
  }
}

/**
 * Add meaning matches to what word search found. A passage found by meaning alone is given a score just at or above
 * the answer threshold, scaled by how alike it is, so a strong word match still ranks first.
 */
export async function withMeaning(accountId: number, question: string, byWords: Passage[], limit = 3): Promise<Passage[]> {
  if (!meaningSearchOn() || !question.trim()) return byWords;
  let qv: number[];
  try { [qv] = await embed([question]); } catch (e) {
    console.error(`[embeddings] the question could not be embedded, falling back to words: ${(e as Error)?.message}`);
    return byWords;
  }
  const rows = (await withAccount(accountId, (q) => q.query<{ id: number; article_id: number; title: string; body: string; embedding: number[] }>(
    `SELECT p.id, p.article_id, a.title, p.body, p.embedding FROM passages p JOIN articles a ON a.id = p.article_id WHERE a.state = 'live' AND p.embedding IS NOT NULL`))).rows;
  const min = ENV.embeddingsMin;
  const merged = new Map<number, Passage>();
  for (const p of byWords) if (p.passageId != null) merged.set(p.passageId, p);
  for (const r of rows) {
    const cos = cosine(qv, r.embedding);
    if (cos < min) continue;
    const meaning = MIN_SCORE + (1 - MIN_SCORE) * 0.8 * ((cos - min) / (1 - min));
    const had = merged.get(r.id);
    merged.set(r.id, { articleId: r.article_id, title: r.title, passage: r.body, passageId: r.id, score: Math.max(had?.score ?? 0, meaning) });
  }
  return [...merged.values()].sort((a, b) => b.score - a.score || a.passageId! - b.passageId!).slice(0, limit);
}
