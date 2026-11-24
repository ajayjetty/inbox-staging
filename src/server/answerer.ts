/**
 * The answerer: answers a website visitor from the knowledge base, and drafts replies for a person to approve.
 * It never sends. A draft is a row that waits for a yes; only sendDoor.ts sends.
 * Carried over from the parent engine's visitor chat (rules: answer only from facts, never guess, hand to a person).
 */
import { withAccount, type Row } from "./db";
import { auditIn } from "./audit";
import { conversationById, lastCustomerMessageId, messagesOf, promptTail, addMessage } from "./conversations";
import { lexemesOf, MIN_SCORE, search, searchIn, sentencesOf, type Passage } from "./knowledge";
import { askModel, standIn, translateText, type ModelAnswer } from "./model";
import { ENV } from "./env";
import { LANG_NAME, type CustomerLang } from "./language";
import { withMeaning } from "./embeddings";
import { phrasesIn, rulesOf } from "./rules";
import { recordGap } from "./reviews";
import { applyReading, readMessage, type Reading } from "./reader";

export type Found = { answer: ModelAnswer; source: Passage | null; refused?: string; unsupported?: string[] };

/** Word stems that are only politeness. They are not counted as claims. */
const COURTESY = new Set(["thank", "ask", "sure", "hello", "hi", "happi", "help", "pleas", "welcom", "yes", "sorri", "hope", "great", "question", "glad", "cours", "certain", "good", "day", "let", "know", "get", "touch", "write", "regard"]);

/** A sentence needs at least this share of its words to be found in the passages it was given. */
export const MIN_SUPPORT = 0.6;

/**
 * Saying the opposite with the same words. Word stems cannot see "not": "bikes CAN be returned" and "bikes CANNOT be
 * returned" share every stem. So after the word check, each sentence of an answer is held against the sentences of
 * the articles it most resembles: it must agree with at least one of them on two things, whether it is a "not"
 * sentence, and which side of a short list of opposites it is on (open or closed, before or after, with or without).
 *
 * This is a narrow guard, not understanding. It catches a flipped "not" and the listed opposites. It does not catch
 * an opposite it has no word for, and a long sentence with a "not" in one half and none in the other can fool it.
 */
const NOT_WORDS = /\b(?:not|no|never|cannot|without|unable|neither|nor)\b|n['’]t\b/gi;
const OPPOSITES: Array<[RegExp, RegExp]> = [
  [/\bopen(?:s|ed|ing)?\b/i, /\bclos(?:e|es|ed|ing)\b/i], [/\bbefore\b/i, /\bafter\b/i], [/\bwith\b/i, /\bwithout\b/i], [/\balways\b/i, /\bnever\b/i],
  [/\binclud(?:e|es|ed|ing)\b/i, /\bexclud(?:e|es|ed|ing)\b/i], [/\baccept(?:s|ed)?\b/i, /\b(?:refus|reject)(?:e|es|ed)?\b/i], [/\ballow(?:s|ed)?\b/i, /\b(?:forbid(?:s|den)?|prohibit(?:s|ed)?)\b/i],
  [/\bmore\b/i, /\b(?:less|fewer)\b/i], [/\bearlier\b/i, /\blater\b/i], [/\bat least\b/i, /\bat most\b/i], [/\bmaximum\b/i, /\bminimum\b/i], [/\bfree\b/i, /\b(?:charged?|fee)\b/i],
];
// A leading "No," or "Yes," answers the question and is not part of the claim: "No, we do not ship bikes" says one "not".
const claimOf = (text: string): string => text.replace(/^\s*(?:no|yes)\b\s*[,.:;!-]+\s*/i, "");
const isNot = (text: string): boolean => (claimOf(text).match(NOT_WORDS) ?? []).length % 2 === 1;
const opposed = (a: string, b: string): boolean => OPPOSITES.some(([x, y]) => (x.test(a) && !y.test(a) && y.test(b) && !x.test(b)) || (y.test(a) && !x.test(a) && x.test(b) && !y.test(b)));
/** How much of a sentence's claim words a source sentence must share before the two are compared. */
const RESEMBLES = 0.6;

/**
 * The check in code after a real model answers: is each sentence backed by the passages? Returns the sentences that
 * are not. A number (a price, a date, a count of days) that is not in the passages is always unsupported, however
 * well the rest of the sentence matches. So is a sentence that says the opposite of the article sentences it
 * resembles.
 */
export async function unsupportedSentences(accountId: number, answer: string, passages: Passage[], names: Array<string | null | undefined> = []): Promise<string[]> {
  const sentences = sentencesOf(answer);
  if (!sentences.length) return [];
  const source = passages.map((p) => `${p.title}. ${p.passage}`).join(" ");
  // Names are not claims: a greeting to the customer and a sign-off with the business name are fine.
  const sourceSentences = passages.flatMap((p) => sentencesOf(p.passage));
  const lex = await withAccount(accountId, (q) => lexemesOf(q, [`${source} ${names.filter(Boolean).join(" ")}`, ...sentences, ...sourceSentences]));
  const have = new Set(lex[0] ?? []);
  const sourceLex = sourceSentences.map((_, i) => new Set(lex[1 + sentences.length + i] ?? []));
  const numbersIn = (t: string) => t.match(/\d+(?:[.,]\d+)*/g) ?? [];
  const sourceNumbers = new Set(numbersIn(source));
  const bad: string[] = [];
  sentences.forEach((sentence, i) => {
    const words = lex[i + 1] ?? [];
    if (numbersIn(sentence).some((n) => !sourceNumbers.has(n))) { bad.push(sentence); return; }
    // Courtesy carries no claim: a sentence made only of words like "thanks" and "happy to help" passes.
    const claims = words.filter((w) => !COURTESY.has(w));
    if (!claims.length) return;
    const hit = words.filter((w) => have.has(w) || COURTESY.has(w)).length / words.length;
    // A short sentence has no room for a stray word: every word in it must be backed ("I have no rules" is not).
    if (words.length < 3 ? hit < 1 : hit < MIN_SUPPORT) { bad.push(sentence); return; }
    // Same words, opposite meaning: compare with the article sentences this one most resembles.
    const alike = sourceSentences.filter((_, k) => claims.filter((w) => sourceLex[k].has(w)).length / claims.length >= RESEMBLES);
    if (alike.length && !alike.some((src) => isNot(src) === isNot(sentence) && !opposed(sentence, src))) bad.push(sentence);
  });
  return bad;
}

/**
 * Find the passages, then ask. An answer with no passage behind it is never given. When a real model wrote the
 * answer, it is checked against the passages in code: a website chat answer with an unsupported sentence is replaced
 * by "I do not know"; a draft keeps its words but lists the unsupported sentences for the person who reads it.
 */
export async function answerFrom(account: { id: number; name: string }, kind: "chat" | "draft", question: string, history: Array<{ role: "user" | "assistant"; content: string }>, passages: Passage[], customerName?: string | null, conversationId?: number | null): Promise<Found> {
  const rules = await rulesOf(account.id);
  const good = (await withMeaning(account.id, question, passages)).filter((p) => p.score >= MIN_SCORE);
  const ask = { business: account.name, kind, question, history, passages: good.map((p) => ({ title: p.title, passage: p.passage })), customerName, tone: rules.tone, neverSay: rules.neverSay, meter: { accountId: account.id, conversationId: conversationId ?? null, kind } };
  const answer = await askModel(ask);
  if (!answer.knew) return { answer, source: null };
  const dontKnow = (): ModelAnswer => ({ ...standIn({ ...ask, passages: [] }), by: answer.by });
  // The account's own rules, checked in code whoever wrote the answer.
  const banned = phrasesIn(answer.text, rules.neverSay);
  if (banned.length && kind === "chat") return { answer: dontKnow(), source: null, refused: `the answer used a phrase the account's rules ban: ${banned.join(", ")}`, unsupported: banned };
  const flags = banned.map((b) => `Uses a phrase your rules ban: "${b}"`);
  if (answer.by === "model") {
    const bad = await unsupportedSentences(account.id, answer.text, good, [account.name, customerName]);
    if (bad.length && kind === "chat") return { answer: dontKnow(), source: null, refused: "the model's answer said something the articles do not say", unsupported: bad };
    flags.push(...bad);
  }
  return { answer, source: good[0] ?? null, ...(flags.length ? { unsupported: flags } : {}) };
}

export const NO_DRAFT_NOTE = "The AI could not write a draft because the model failed or timed out. Please reply yourself.";

/** Write a draft reply to the last customer message. Any older waiting draft by the model is replaced. */
export async function makeDraft(account: { id: number; name: string }, conversationId: number, given?: Reading): Promise<number | null> {
  const ctx = await withAccount(account.id, async (q) => {
    const c = await conversationById(q, conversationId);
    if (!c) return null;
    const rows = await messagesOf(q, conversationId);
    const inReplyTo = await lastCustomerMessageId(q, conversationId);
    const last = [...rows].reverse().find((r) => r.sender === "customer");
    if (!last || inReplyTo == null) return null;
    return { c, rows, inReplyTo, question: last.body as string, passages: await searchIn(q, last.body) };
  });
  if (!ctx) return null;
  // A subject the account has said always goes to a person gets no draft from the AI, on any channel: a person
  // writes the reply from scratch. The ticket is marked as needing one, with the reason.
  const reading = given ?? await readMessage(account.id, ctx.question, conversationId);
  if (!given) await applyReading(account.id, conversationId, reading);
  // Nothing could read it: the AI writes nothing. applyReading has told staff why.
  if (!reading.read) return null;
  ctx.c.language = reading.language ?? ctx.c.language;
  if (reading.topics.length) {
    await withAccount(account.id, async (q) => {
      await q.query(`UPDATE drafts SET status = 'superseded', settled_at = now() WHERE conversation_id = $1 AND status = 'waiting' AND made_by = 'model'`, [conversationId]);
      await q.query(`UPDATE conversations SET needs_person = true WHERE id = $1`, [conversationId]);
      const { recordHandoff } = await import("./handoff");
      await recordHandoff(q, account.id, ctx.c, "topic", ctx.question, [], new Date());
    });
    return null;
  }
  // The model is asked outside any transaction, so a slow model never holds the database.
  // A customer who wrote in another language, and a real model to hand: the question is put into English so the
  // articles can be searched, the answer is written and checked in English as always, and then the checked answer
  // is translated for the person who will read it and decide. The translation itself is not checked by code, except
  // that it may not change a number; the draft says so, and the checked English is kept beside it.
  const lang = (ctx.c.language ?? null) as CustomerLang | null;
  const meter = { accountId: account.id, conversationId, kind: "draft" };
  let question = ctx.question, passages = ctx.passages, translated: { to: CustomerLang; checked: string } | null = null;
  const flags: string[] = [];
  const canTranslate = !!lang && lang !== "en" && ENV.modelProvider !== "stand-in";
  if (canTranslate) {
    const english = await translateText(ctx.question, "English", meter).catch((e) => { console.error("[translate] the question could not be translated:", (e as Error)?.message); return null; });
    if (english) { question = english; passages = await search(account.id, english); }
  }
  let found: Awaited<ReturnType<typeof answerFrom>>;
  try { found = await answerFrom(account, "draft", question, promptTail(ctx.rows as Row[] as Array<{ sender: string; body: string }>), passages, ctx.c.visitor_name, conversationId); }
  catch (e) {
    // The message is already filed. A model that failed or timed out leaves it with a person, who is told why there is no draft.
    console.error(`[draft] account ${account.id}: no draft, the model failed: ${(e as Error)?.message ?? e}`);
    await withAccount(account.id, async (q) => {
      await q.query(`UPDATE conversations SET needs_person = true WHERE id = $1`, [conversationId]);
      await addMessage(q, { id: conversationId, account_id: account.id }, "system", NO_DRAFT_NOTE);
    });
    return null;
  }
  if (canTranslate && found.answer.knew) {
    const there = await translateText(found.answer.text, LANG_NAME[lang!], meter).catch((e) => { console.error("[translate] the answer could not be translated:", (e as Error)?.message); return null; });
    const numbers = (t: string) => (t.match(/\d+(?:[.,]\d+)?/g) ?? []).sort().join(" ");
    if (there && numbers(there) === numbers(found.answer.text)) { translated = { to: lang!, checked: found.answer.text }; found.answer = { ...found.answer, text: there }; }
    else flags.push(there ? `The model's ${LANG_NAME[lang!]} translation changed a number, so the draft was left in English.` : `The model gave no ${LANG_NAME[lang!]} translation, so the draft is in English.`);
  }
  if (flags.length) found.unsupported = [...(found.unsupported ?? []), ...flags];
  return withAccount(account.id, async (q) => {
    await q.query(`UPDATE drafts SET status = 'superseded', settled_at = now() WHERE conversation_id = $1 AND status = 'waiting' AND made_by = 'model'`, [conversationId]);
    const id = (await q.query<{ id: number }>(
      `INSERT INTO drafts (account_id, conversation_id, in_reply_to, body, made_by, source_article_id, source_passage) VALUES ($1,$2,$3,$4,'model',$5,$6) RETURNING id`,
      [account.id, conversationId, ctx.inReplyTo, found.answer.text, found.source?.articleId ?? null, found.source?.passage ?? null])).rows[0].id;
    if (found.unsupported?.length) await q.query(`UPDATE drafts SET unsupported = $2 WHERE id = $1`, [id, found.unsupported]);
    if (translated) await q.query(`UPDATE drafts SET checked_text = $2, translated_to = $3 WHERE id = $1`, [id, translated.checked, translated.to]);
    if (!found.source) await recordGap(q, account.id, conversationId, ctx.question);
    await auditIn(q, account.id, { kind: "model" }, "draft_made", conversationId, { draftId: id, by: found.answer.by, knew: found.answer.knew, articleId: found.source?.articleId ?? null, unsupported: found.unsupported?.length ?? 0 });
    return id;
  });
}


/**
 * What the website chat would say to this question right now, and why, without a visitor and without filing
 * anything. The answer is made the same way a real one is (same search, same model, same checks).
 */
export async function tryQuestion(account: { id: number; name: string }, question: string): Promise<{ would_answer: boolean; answer: string | null; from: string | null; why: string; search: Awaited<ReturnType<typeof import("./knowledge").explainSearch>> }> {
  const { explainSearch, search } = await import("./knowledge");
  const text = String(question ?? "").trim().slice(0, 800);
  const shown = await explainSearch(account.id, text);
  const none = (why: string) => ({ would_answer: false, answer: null, from: null, why, search: shown });
  if (!text) return none("Type a question.");
  const reading = await readMessage(account.id, text);
  if (!reading.read) return none(`This could not be read for its meaning (${reading.why}), so the AI would not answer. A person would reply.`);
  if (reading.topics.length) return none(`This mentions "${reading.topics[0]}", which is on your "always a person" list. The AI does not answer it; the visitor is told a person will reply.`);
  if (reading.wantsPerson) return none("This asks for a person. The AI steps back and the visitor is told a person will reply.");
  if (!shown.words.length) return none("There is no word in this question to search by.");
  if (!shown.passages.length) return none(`No live article has any of these words: ${shown.words.join(", ")}. Write an article that does, or add a line to "Your own words".`);
  const best = shown.passages[0];
  if (!best.enough) return none(`The closest is "${best.title}", but it does not cover enough of the question${best.missing.length ? `: it has nothing for ${best.missing.map((w) => `"${w}"`).join(", ")}` : ""}. The chat would say it does not know, and a person would reply. If "${best.title}" is the right article, say it in the customer's words, or add a line to "Your own words".`);
  const found = await answerFrom(account, "chat", text, [], await search(account.id, text), null, null);
  if (found.refused) return none(`"${best.title}" was found, but the answer was not let through: ${found.refused}.`);
  if (!found.answer.knew || !found.source) return none(`"${best.title}" was found, but the model said it did not know from it.`);
  return { would_answer: true, answer: found.answer.text, from: found.source.title, why: `Answered from "${found.source.title}"${shown.through_word_list.length ? `, with your own word list standing in for ${shown.through_word_list.map((w) => `"${w}"`).join(", ")}` : ""}.`, search: shown };
}

