/**
 * What an account lets its answerer say: a tone, phrases it must never use, and topics that always go to a person.
 * The tone goes to the model as style. The other two are enforced in code, after the answer comes back and before
 * a customer sees anything, because a rule a model is merely asked to follow is not a rule.
 */
import { sys } from "./db";

export type Rules = { tone: string | null; neverSay: string[]; alwaysPerson: string[] };
const tidy = (list: unknown, max = 50): string[] => (Array.isArray(list) ? list : []).map((s) => String(s ?? "").trim().slice(0, 120)).filter(Boolean).slice(0, max);

export async function rulesOf(accountId: number): Promise<Rules> {
  const r = (await sys((q) => q.query<{ tone: string | null; never_say: string[]; always_person: string[] }>(`SELECT tone, never_say, always_person FROM accounts WHERE id = $1`, [accountId]))).rows[0];
  return { tone: r?.tone ?? null, neverSay: r?.never_say ?? [], alwaysPerson: r?.always_person ?? [] };
}

export async function saveRules(accountId: number, input: { tone?: unknown; neverSay?: unknown; alwaysPerson?: unknown; webChatMode?: unknown }): Promise<Rules & { webChatMode: string }> {
  const tone = typeof input.tone === "string" && input.tone.trim() ? input.tone.trim().slice(0, 300) : null;
  // Answering by itself is only ever an explicit choice. A save that does not mention the mode leaves it as it is.
  const mode = input.webChatMode === "answer" || input.webChatMode === "draft" ? input.webChatMode : (await sys((q) => q.query<{ web_chat_mode: string }>(`SELECT web_chat_mode FROM accounts WHERE id = $1`, [accountId]))).rows[0]?.web_chat_mode ?? "draft";
  await sys((q) => q.query(`UPDATE accounts SET tone = $2, never_say = $3, always_person = $4, web_chat_mode = $5 WHERE id = $1`, [accountId, tone, tidy(input.neverSay), tidy(input.alwaysPerson), mode]));
  return { ...(await rulesOf(accountId)), webChatMode: mode };
}

const flat = (s: string): string => ` ${s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `;
/** The phrases from `list` that appear in `text`, as whole words, whatever the case or punctuation. */
export function phrasesIn(text: string, list: string[]): string[] {
  const hay = flat(text);
  return list.filter((p) => { const needle = flat(p); return needle.trim().length > 0 && hay.includes(needle); });
}
