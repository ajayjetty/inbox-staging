/**
 * STAND-IN ONLY. Word lists that imitate the model's reading, so the keyless demo and the test suite can run. They are
 * used only when INBOX_READER=stand-in. They miss most ways of saying things and must not be relied on: a real install
 * reads messages with the model (reader.ts), and is told plainly when it cannot.
 */
import { isStopWord } from "./optOuts";
import { confirms } from "./analytics";
import { detectLanguage } from "./language";
import { phrasesIn } from "./rules";
import type { Reading } from "./reader";

/**
 * A plain-language request to stop. People do not have to use a keyword. This list is deliberately narrow: it catches
 * clear requests. Anything it misses still reaches a person, who can mark the customer as opted out by hand.
 */
const PLAIN_STOP = [
  /\b(please\s+)?(stop|quit)\s+(texting|messaging|emailing|contacting|sending|writing)\b/i,
  /\bdo\s*n[o']?t\s+(text|message|email|contact|write\s+to)\s+me\b/i,
  /\b(take|remove)\s+me\s+off\b/i,
  /\bremove\s+(me|my\s+(number|email|address))\b/i,
  /\bunsubscribe\s+me\b/i,
  /\bno\s+more\s+(texts|messages|emails)\b/i,
  /\bleave\s+me\s+alone\b/i,
  /\bi\s+(want|wish)\s+to\s+(opt\s*out|unsubscribe)\b/i,
];
export function isOptOutRequest(body: string): boolean {
  const text = String(body ?? "").trim();
  if (!text) return false;
  if (isStopWord(text)) return true;
  return text.length <= 300 && PLAIN_STOP.some((r) => r.test(text));
}

const UPSET = [
  /\b(ridiculous|unacceptable|outrageous|disgraceful|appalling|useless|pathetic|furious|livid|fuming|disgusted)\b/i,
  /\b(worst|terrible|awful|horrible|shocking)\s+(service|experience|support|company|shop|customer service)\b/i,
  /\b(this is|that is|it is|you are|you're)\s+(a\s+)?(joke|disgrace|scam|rip[\s-]?off)\b/i,
  /\b(i am|i'm|im)\s+(so\s+|very\s+|really\s+|extremely\s+)?(angry|upset|annoyed|fed up|sick of|frustrated)\b/i,
  /\b(make|file|lodge|raise)\s+a\s+(formal\s+)?complaint\b/i,
  /\bi\s+want\s+to\s+complain\b/i,
  /\b(never|not)\s+(buying|shopping|ordering|coming)\s+(from|with|to|back)\b/i,
  /\b(sue|lawyer|solicitor|trading standards|chargeback)\b/i,
];
export function isUpset(text: string): boolean {
  const t = String(text ?? "");
  if (UPSET.some((r) => r.test(t))) return true;
  // Shouting: a message of some length that is nearly all capitals, or one with a run of exclamation marks.
  const letters = t.replace(/[^A-Za-z]/g, "");
  if (letters.length >= 12 && letters.replace(/[^A-Z]/g, "").length / letters.length > 0.8) return true;
  return /!{3,}/.test(t);
}
/** A visitor asking for a person. Narrow on purpose; anything else still reaches the inbox for a person to see. */
function asksForPerson(text: string): boolean {
  return /\b(human|real person|a person|an agent|someone (real|on your team)|representative|speak (to|with) (someone|somebody|a manager)|talk (to|with) (someone|somebody|a manager))\b/i.test(text);
}

/** An order number in a customer's words: "order 5512", "order #A-1042", "order no. 77120". */
export function orderNumberIn(text: string): string | null {
  const m = /\border(?:\s+(?:number|no\.?|ref(?:erence)?))?\s*[:#]?\s*([A-Z]{0,4}-?\d{3,12})\b/i.exec(String(text ?? ""));
  return m ? m[1].toUpperCase() : null;
}

export const standInReading = (text: string, topics: string[], subjects: string[] = [], subject = ""): Reading => ({ read: true, by: "stand-in", stop: isOptOutRequest(text), wantsPerson: asksForPerson(text), upset: isUpset(text), thanks: confirms(text), language: detectLanguage(text), topics: phrasesIn(text, topics), about: phrasesIn(`${subject} ${text}`, subjects), order: orderNumberIn(`${subject} ${text}`) });
