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

function passagesOf(body: string): string[] {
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

/**
 * Words that ask but name nothing: "Can I GET a refund?", "I NEED to KNOW about returns". They are left out before a
 * question is scored, so the words that carry the subject decide. Stems, as Postgres makes them.
 */
const FILLER = new Set(["get", "got", "need", "want", "know", "tell", "pleas", "thank", "hello", "hi", "hey", "wonder", "ask", "question"]);
const meaningful = (lex: string[]): string[] => { const kept = lex.filter((w) => !FILLER.has(w)); return kept.length ? kept : lex; };

/**
 * Other ways this account says a word. `alt.get("helmet")` is a list of word groups, any one of which found whole in
 * a passage counts as "helmet" being there (for instance [["item"]]). Built per question from the account's word list.
 */
export type Alternatives = Map<string, string[][]>;
const has = (w: string, where: Set<string>, alt?: Alternatives): boolean => where.has(w) || !!alt?.get(w)?.some((phrase) => phrase.every((x) => where.has(x)));

function cover(qs: string[], inPassage: Set<string>, inTitle: Set<string>, alt?: Alternatives): number {
  qs = meaningful(qs);
  if (!qs.length) return 0;
  let hit = 0, own = 0;
  for (const w of qs) { hit += has(w, inPassage, alt) ? 1 : has(w, inTitle, alt) ? 0.75 : 0; if (inPassage.has(w) || inTitle.has(w)) own++; }
  // One word, found only through the account's word list, is not enough to answer on: "I need to know about a
  // helmet" must not be answered with the returns policy because a helmet is an "item".
  if (qs.length === 1 && own === 0) return Math.min(hit, 0.45);
  // A question of two meaningful words must match on both. One shared common word ("bike") is not an answer.
  if (qs.length === 2 && hit < 2) return (hit / 2) * 0.9;
  return hit / qs.length;
}

/**
 * How well a passage covers a question, from 0 to 1, given word stems. A long message is scored sentence by sentence
 * and the best sentence counts, so "Hello, I bought a helmet last week. Can I return it?" is judged on the question in it.
 */
export function scoreLexemes(sentences: string[][], whole: string[], passage: string[], title: string[], alt?: Alternatives): number {
  const inPassage = new Set(passage), inTitle = new Set(title);
  const all = cover(whole, inPassage, inTitle, alt);
  let best = all;
  for (const s of sentences) if (s.length) best = Math.max(best, cover(s, inPassage, inTitle, alt));
  // The whole message breaks ties between passages that answer one sentence equally well.
  return Math.min(1, best + all / 100);
}

export function sentencesOf(text: string): string[] {
  return text.split(/[.?!\n]+/).map((s) => s.trim()).filter(Boolean);
}

/** The account's word list as it is kept: groups of words or short phrases that mean the same thing to this business. */
export type WordGroups = string[][];
function cleanWordGroups(input: unknown): { ok: boolean; why?: string; groups: WordGroups } {
  if (!Array.isArray(input)) return { ok: false, why: "Give a list of groups.", groups: [] };
  const groups: WordGroups = [];
  for (const g of input) {
    const words = [...new Set((Array.isArray(g) ? g : String(g ?? "").split(",")).map((w) => String(w ?? "").trim().toLowerCase().replace(/\s+/g, " ")).filter(Boolean))];
    if (!words.length) continue;
    if (words.length < 2) return { ok: false, why: `"${words[0]}" is alone on its line. A line needs at least two words or phrases that mean the same.`, groups: [] };
    if (words.length > 12) return { ok: false, why: `The line starting "${words[0]}" has more than 12 entries.`, groups: [] };
    if (words.some((w) => w.length > 40)) return { ok: false, why: "An entry is at most 40 characters.", groups: [] };
    groups.push(words);
  }
  if (groups.length > 200) return { ok: false, why: "At most 200 lines.", groups: [] };
  return { ok: true, groups };
}
export async function wordGroupsOf(accountId: number): Promise<WordGroups> {
  return withAccount(accountId, async (q) => ((await q.query<{ synonyms: WordGroups | null }>(`SELECT synonyms FROM account_settings LIMIT 1`)).rows[0]?.synonyms ?? []));
}
export async function saveWordGroups(accountId: number, input: unknown): Promise<{ ok: boolean; why?: string; groups: WordGroups }> {
  const clean = cleanWordGroups(input);
  if (!clean.ok) return clean;
  await withAccount(accountId, (q) => q.query(`INSERT INTO account_settings (account_id, synonyms) VALUES ($1,$2) ON CONFLICT (account_id) DO UPDATE SET synonyms = excluded.synonyms`, [accountId, JSON.stringify(clean.groups)]));
  return clean;
}

/** For one question: which of its words have another way of being said in this account's list. */
async function alternativesFor(q: Q, whole: string[]): Promise<Alternatives> {
  const alt: Alternatives = new Map();
  const groups = (await q.query<{ synonyms: WordGroups | null }>(`SELECT synonyms FROM account_settings LIMIT 1`)).rows[0]?.synonyms ?? [];
  if (!groups.length) return alt;
  const flat = groups.flat(), lex = await lexemesOf(q, flat), inQuestion = new Set(whole);
  let at = 0;
  for (const g of groups) {
    const phrases = g.map((_, i) => lex[at + i] ?? []).filter((p) => p.length);
    at += g.length;
    // A phrase of the group that is in the question, whole, can be met by any other phrase of the same group.
    for (const p of phrases) if (p.every((w) => inQuestion.has(w))) for (const w of p) alt.set(w, [...(alt.get(w) ?? []), ...phrases.filter((o) => o !== p)]);
  }
  return alt;
}

export async function searchIn(q: Q, question: string, limit = 3): Promise<Passage[]> {
  const sentences = sentencesOf(question).slice(0, 20);
  const lex = await lexemesOf(q, [question, ...sentences]);
  const asked = lex[0] ?? [];
  if (!asked.length) return [];
  const alt = await alternativesFor(q, asked);
  // Passages are looked for by the question's own words and by this account's other ways of saying them.
  const whole = [...new Set([...asked, ...[...alt.values()].flat(2)])];
  // Any passage (or title) of a live article that holds at least one of the question's words is a candidate.
  const rows = (await q.query<{ id: number; article_id: number; title: string; body: string; lex: string[]; tlex: string[] }>(`
    SELECT p.id, p.article_id, a.title, p.body, tsvector_to_array(p.tsv) AS lex, tsvector_to_array(to_tsvector('english', a.title)) AS tlex
    FROM passages p JOIN articles a ON a.id = p.article_id
    WHERE a.state = 'live' AND (tsvector_to_array(p.tsv) && $1::text[] OR tsvector_to_array(to_tsvector('english', a.title)) && $1::text[])
    LIMIT 500`, [whole])).rows;
  return rows.map((r) => ({ articleId: r.article_id, title: r.title, passage: r.body, passageId: r.id, score: scoreLexemes(lex.slice(1), asked, r.lex ?? [], r.tlex ?? [], alt) }))
    .filter((p) => p.score > 0).sort((x, y) => y.score - x.score || x.passageId! - y.passageId!).slice(0, limit);
}

/**
 * The same search, with its working shown: which words of the question counted, which the account's word list
 * stood in for, and for each passage found, which of the question's words it does not have. For the "try a
 * question" box, so someone writing articles can see why a question was or was not answered.
 */
export async function explainSearch(accountId: number, question: string): Promise<{ words: string[]; left_out: string[]; through_word_list: string[]; passages: Array<{ title: string; passage: string; score: number; enough: boolean; missing: string[] }> }> {
  return withAccount(accountId, async (q) => {
    const asked = (await lexemesOf(q, [question]))[0] ?? [];
    const words = meaningful(asked), alt = await alternativesFor(q, asked);
    const found = await searchIn(q, question, 5);
    const passageLex = await lexemesOf(q, found.map((p) => `${p.title}. ${p.passage}`));
    return {
      words, left_out: asked.filter((w) => !words.includes(w)), through_word_list: [...alt.keys()],
      passages: found.map((p, i) => { const in_ = new Set(passageLex[i] ?? []); return { title: p.title, passage: p.passage, score: Math.round(p.score * 100) / 100, enough: p.score >= MIN_SCORE, missing: words.filter((w) => !has(w, in_, alt)) }; }),
    };
  });
}

export async function search(accountId: number, question: string, limit = 3): Promise<Passage[]> {
  return withAccount(accountId, (q) => searchIn(q, question, limit));
}

/** Up to this much article text is shown to a model whole. A longer base is cut to the passages search ranks highest. */
const SHOW_ALL_CHARS = 8000;
const SHOW_MOST = 12;

/**
 * What a model is shown for a question. Search puts the passages in order; it does not decide whether one answers.
 * A base short enough is shown whole, so a question in other words, or another language, still meets the right article.
 */
export async function candidates(accountId: number, question: string): Promise<Passage[]> {
  return withAccount(accountId, async (q) => {
    const ranked = await searchIn(q, question, SHOW_MOST);
    const size = (await q.query<{ n: number }>(`SELECT coalesce(sum(length(p.body) + length(a.title)), 0)::int AS n FROM passages p JOIN articles a ON a.id = p.article_id WHERE a.state = 'live'`)).rows[0].n;
    if (size > SHOW_ALL_CHARS) return ranked;
    const rest = (await q.query<{ id: number; article_id: number; title: string; body: string }>(`SELECT p.id, p.article_id, a.title, p.body FROM passages p JOIN articles a ON a.id = p.article_id WHERE a.state = 'live' AND NOT (p.id = ANY($1::int[])) ORDER BY p.id`, [ranked.map((p) => p.passageId!)])).rows;
    return [...ranked, ...rest.map((r) => ({ articleId: r.article_id, title: r.title, passage: r.body, passageId: r.id, score: 0 }))];
  });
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
