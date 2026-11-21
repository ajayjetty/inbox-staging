/**
 * The customer's language.
 *
 * Two modest things. First, a guess at which of four languages a message is in (English, Spanish, French, German),
 * from its commonest small words. It answers only when it is fairly sure, and otherwise says nothing. Second, the
 * chat's own fixed lines ("I do not know that yet", "a person will reply") in those languages, so a visitor who
 * wrote in Spanish is at least told in Spanish that a person is coming.
 *
 * What this is not: translation of answers. The stand-in model repeats the article as it is written. With a real
 * model, a drafted reply can be translated for a person to read and approve (see answerer.ts); nothing translated is
 * ever sent without a person reading it.
 */
export const CUSTOMER_LANGS = ["en", "es", "fr", "de"] as const;
export type CustomerLang = (typeof CUSTOMER_LANGS)[number];
export const LANG_NAME: Record<CustomerLang, string> = { en: "English", es: "Spanish", fr: "French", de: "German" };

const WORDS: Record<CustomerLang, string[]> = {
  en: "the and is are you your do does how what my have can with for this that please it of to we our was will when where which would could there their not".split(" "),
  es: "el la los las de que y es en un una por para con no mi su cómo como qué tiene tienen puedo hola gracias está cuánto cuanto dónde donde me se lo del al pero más muy quiero necesito ustedes usted".split(" "),
  fr: "le la les des est et je vous pour avec pas une un que mon ma bonjour merci comment puis avez où quel quelle nous votre vos sur dans ce cette mais très voudrais besoin suis".split(" "),
  de: "der die das und ist ich sie nicht mit für ein eine wie kann haben hallo danke wann wo mein meine bitte sind wir ihr ihre auf zu den dem aber sehr möchte brauche habe".split(" "),
};
const SETS = Object.fromEntries(Object.entries(WORDS).map(([k, v]) => [k, new Set(v)])) as Record<CustomerLang, Set<string>>;

/** Which of the four languages this is, or null when it is too short or too mixed to say. */
export function detectLanguage(text: string): CustomerLang | null {
  const tokens = String(text ?? "").toLowerCase().match(/[a-zà-öø-ÿß]+/g) ?? [];
  if (tokens.length < 3) return null;
  const score = CUSTOMER_LANGS.map((l) => ({ l, n: tokens.filter((t) => SETS[l].has(t)).length })).sort((a, b) => b.n - a.n);
  // Sure enough means: at least two of its small words, clearly more than any other language has.
  return score[0].n >= 2 && score[0].n >= score[1].n * 1.5 + 0.5 ? score[0].l : null;
}

const LINES: Record<string, Partial<Record<CustomerLang, string>>> = {
  "I do not know that yet, and I will not guess. A person on the team will reply here. If you leave your email, they can reach you there too.": {
    es: "Todavía no lo sé y no voy a adivinar. Una persona del equipo le responderá aquí. Si deja su correo, también podrán escribirle allí.",
    fr: "Je ne le sais pas encore et je ne vais pas deviner. Une personne de l'équipe vous répondra ici. Si vous laissez votre adresse e-mail, elle pourra aussi vous y joindre.",
    de: "Das weiß ich noch nicht, und ich werde nicht raten. Jemand aus dem Team antwortet Ihnen hier. Wenn Sie Ihre E-Mail-Adresse hinterlassen, erreicht man Sie auch dort.",
  },
  "Thanks. A person on the team will reply here.": { es: "Gracias. Una persona del equipo le responderá aquí.", fr: "Merci. Une personne de l'équipe vous répondra ici.", de: "Danke. Jemand aus dem Team antwortet Ihnen hier." },
  "I have asked a person on the team to reply here.": { es: "He pedido a una persona del equipo que le responda aquí.", fr: "J'ai demandé à une personne de l'équipe de vous répondre ici.", de: "Ich habe jemanden aus dem Team gebeten, Ihnen hier zu antworten." },
  "A person on the team will reply to this here.": { es: "Una persona del equipo responderá a esto aquí.", fr: "Une personne de l'équipe répondra à cela ici.", de: "Jemand aus dem Team antwortet hier darauf." },
  "Glad that helped. If anything else comes up, just ask here.": { es: "Me alegra que haya servido. Si surge algo más, pregunte aquí.", fr: "Ravi que cela ait aidé. Si vous avez une autre question, posez-la ici.", de: "Schön, dass das geholfen hat. Wenn noch etwas ist, fragen Sie einfach hier." },
  "I am sorry about this. I have asked a person on the team to reply here.": { es: "Lamento lo ocurrido. He pedido a una persona del equipo que le responda aquí.", fr: "Je suis désolé pour cela. J'ai demandé à une personne de l'équipe de vous répondre ici.", de: "Das tut mir leid. Ich habe jemanden aus dem Team gebeten, Ihnen hier zu antworten." },
};
/** One of the chat's fixed lines in the customer's language, or as it was when there is no such line or language. */
export const inLanguage = (line: string, lang: string | null | undefined): string => (lang && LINES[line]?.[lang as CustomerLang]) || line;
export const FIXED_LINES = Object.keys(LINES);
