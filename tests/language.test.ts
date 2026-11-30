import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { agreementReply, boot, type Booted } from "./helper";

let t: Booted;
beforeAll(async () => { t = await boot(); });
afterAll(async () => { delete process.env.ANTHROPIC_API_KEY; (await import("../src/server/model")).setModelFetchForTests(null); await t.stop(); });
const chat = (visitorKey: string, message: string) => { t.limiters.chat.reset(); return t.pub("/api/public/chat", { key: "demo-harbor-bikes", visitorKey, message }).then((r) => r.body); };
const convOf = async (where: string) => (await t.rowsA<any>(`SELECT * FROM conversations WHERE ${where}`))[0];

describe("the customer's language (task 179)", () => {
  it("is guessed from the commonest small words, and left unsaid when it cannot be told", async () => {
    const { detectLanguage } = await import("../src/server/language");
    const sure: Array<[string, string]> = [
      ["Hello, how long is the warranty on a frame? I bought it last year.", "en"],
      ["Do you ship parts to my address, and what does it cost?", "en"],
      ["Hola, ¿cuánto tiempo tiene la garantía del cuadro? Lo compré el año pasado.", "es"],
      ["Buenas tardes, quiero saber si puedo devolver un casco que no me queda bien.", "es"],
      ["Bonjour, est-ce que vous livrez les pièces en France et quel est le prix ?", "fr"],
      ["Je voudrais savoir comment retourner un article, merci pour votre aide.", "fr"],
      ["Hallo, wie lange ist die Garantie für den Rahmen? Ich habe ihn letztes Jahr gekauft.", "de"],
      ["Guten Tag, ich möchte wissen, ob Sie Ersatzteile nach Deutschland liefern. Danke!", "de"],
    ];
    for (const [text, want] of sure) expect(detectLanguage(text), text).toBe(want);
    for (const unsure of ["STOP", "ok", "", "12345 67890", "Garantie?", "la la la", "order 55-1207 kettle lid", "こんにちは、保証について教えてください"]) expect(detectLanguage(unsure), unsure).toBeNull();
  });

  it("the chat's fixed lines exist in all four languages, and anything else is left as it is", async () => {
    const { inLanguage, FIXED_LINES } = await import("../src/server/language");
    const inbound = await import("../src/server/inbound");
    const { DONT_KNOW_CHAT } = await import("../src/server/model");
    // Every fixed line the chat can say has its three translations: none was forgotten.
    expect([DONT_KNOW_CHAT, inbound.PERSON_WILL_REPLY, inbound.ASKED_FOR_PERSON, inbound.PERSON_FOR_TOPIC, inbound.GLAD, inbound.SORRY_PERSON].sort()).toEqual([...FIXED_LINES].sort());
    for (const line of FIXED_LINES) for (const lang of ["es", "fr", "de"]) { const said = inLanguage(line, lang); expect(said, `${lang}: ${line}`).not.toBe(line); expect(said).not.toContain(String.fromCharCode(0x2014)); }
    expect(inLanguage(DONT_KNOW_CHAT, "en")).toBe(DONT_KNOW_CHAT);
    expect(inLanguage(DONT_KNOW_CHAT, null)).toBe(DONT_KNOW_CHAT);
    expect(inLanguage(DONT_KNOW_CHAT, "ja")).toBe(DONT_KNOW_CHAT);
    expect(inLanguage("We are open Tuesday to Saturday.", "es")).toBe("We are open Tuesday to Saturday."); // an answer from an article is never touched
  });

  it("a visitor who writes in Spanish or German is told in that language that a person is coming, and staff see which language it was", async () => {
    const es = await chat("idioma-visitante-0000001", "Hola, ¿puedo alquilar un kayak para el fin de semana con mi familia?");
    expect(es.reply).toMatch(/^Todavía no lo sé y no voy a adivinar\. Una persona del equipo le responderá aquí\./);
    expect(es.needsPerson).toBe(true);
    const c = await convOf("visitor_key = 'idioma-visitante-0000001'");
    expect(c.language).toBe("es");
    expect((await t.call(t.cookieA, `/api/desk/conversations/${c.id}`)).body.conversation.language).toBe("es");
    const de = await chat("sprache-besucher-00000001", "Hallo, kann ich bei Ihnen ein Kajak für das Wochenende mieten? Danke!");
    expect(de.reply).toMatch(/^Das weiß ich noch nicht, und ich werde nicht raten\./);
    expect((await convOf("visitor_key = 'sprache-besucher-00000001'")).language).toBe("de");
    // English is as it always was, and a message too short to tell changes nothing.
    const en = await chat("english-visitor-000000001", "Do you rent kayaks for the weekend, and what does it cost?");
    expect(en.reply).toMatch(/^I do not know that yet/);
    await chat("idioma-visitante-0000001", "ok");
    expect((await convOf("visitor_key = 'idioma-visitante-0000001'")).language).toBe("es");
  });

  it("with no real model, a drafted reply to a French email stays in the language of the article, and is not called a translation", async () => {
    await t.mailIn({ from: "Luc Martin <luc.martin@example.com>", subject: "Garantie", text: "Bonjour, je voudrais savoir quelle est la durée de la garantie pour un cadre, merci pour votre aide." });
    const c = await convOf("visitor_email = 'luc.martin@example.com'");
    expect(c.language).toBe("fr");
    const d = await t.waitingDraft(c.id);
    expect(d).toMatchObject({ translated_to: null, checked_text: null });
    expect(d.body).not.toMatch(/garantie/i);
  });

  it("with a real model (a fake server here): the question is put into English to search, the answer is checked in English, and the person gets a translation with the checked English beside it", async () => {
    const { setModelFetchForTests } = await import("../src/server/model");
    process.env.ANTHROPIC_API_KEY = "made-up-key-for-a-fake-server";
    const asked: string[] = [];
    setModelFetchForTests((async (_url: any, init: any) => {
      const body = JSON.parse(init.body), system = String(body.system), said = String(body.messages.at(-1).content);
      // Other features ask the model too (a suggestion for staff, say). Only the calls of the answer itself are kept.
      if (system.startsWith("Translate")) asked.push(`translate into ${/into (\w+)/.exec(system)![1]}`); else if (system.includes("FACTS, the only things you know")) asked.push("answer");
      const text = system.includes("into English") ? (said.includes("devolver") ? "Can I return an unused item?" : "How long is the warranty on a frame?")
        : system.startsWith("Translate") ? (said.includes("30 days") ? "Puede devolver un artículo sin usar en un plazo de 60 días con el recibo." : "Hola Carmen,\n\nLos cuadros tienen garantía contra defectos de fabricación.\n\nHarbor Bikes")
        : said.includes("unused item") ? "Hi Diego,\n\nYou can return an unused item within 30 days with the receipt.\n\nHarbor Bikes" : "Hi Carmen,\n\nFrames carry a warranty against manufacturing faults.\n\nHarbor Bikes";
      const text2 = agreementReply(body) ?? text;
      return new Response(JSON.stringify({ content: [{ type: "text", text: text2 }], usage: { input_tokens: 10, output_tokens: 10 } }), { status: 200 });
    }) as typeof fetch);
    try {
      await t.mailIn({ from: "Carmen Ruiz <carmen.ruiz@example.com>", subject: "Garantía", text: "Hola, quiero saber cuánto tiempo tiene la garantía del cuadro de mi bicicleta. Gracias." });
      const c = await convOf("visitor_email = 'carmen.ruiz@example.com'");
      expect(c.language).toBe("es");
      expect(asked).toEqual(["translate into English", "answer", "translate into Spanish"]);
      const d = await t.waitingDraft(c.id);
      expect(d.body).toBe("Hola Carmen,\n\nLos cuadros tienen garantía contra defectos de fabricación.\n\nHarbor Bikes");
      expect(d.translated_to).toBe("es");
      expect(d.checked_text).toBe("Hi Carmen,\n\nFrames carry a warranty against manufacturing faults.\n\nHarbor Bikes");
      expect(d.status).toBe("waiting"); // still only a draft: a person reads it before anything goes
      expect((await t.rowsA(`SELECT 1 FROM outbox WHERE recipient = 'carmen.ruiz@example.com'`)).length).toBe(0);
      const shown = (await t.call(t.cookieA, `/api/desk/conversations/${c.id}`)).body.drafts[0];
      expect(shown).toMatchObject({ translated_to: "es", checked_text: d.checked_text });
      expect((await t.rowsA<any>(`SELECT source_article_id FROM drafts WHERE id = $1`, [d.id]))[0].source_article_id).not.toBeNull(); // found by the English question

      // A translation that changes a number is thrown away: the draft stays in the checked English, and says why.
      asked.length = 0;
      await t.mailIn({ from: "Diego Luna <diego.luna@example.com>", subject: "Devolución", text: "Hola, ¿puedo devolver un artículo sin usar que compré la semana pasada? Gracias por su ayuda." });
      const c2 = await convOf("visitor_email = 'diego.luna@example.com'"), d2 = await t.waitingDraft(c2.id);
      expect(asked.at(-1)).toBe("translate into Spanish");
      expect(d2.body).toContain("within 30 days");
      expect(d2).toMatchObject({ translated_to: null, checked_text: null });
      expect(d2.unsupported.join(" ")).toMatch(/Spanish translation changed a number, so the draft was left in English/);

      // An English email makes one call, as before: no translation is asked for.
      asked.length = 0;
      await t.mailIn({ from: "Erin Wood <erin.wood@example.com>", subject: "Warranty", text: "Hello, how long is the warranty on a frame? I bought it last year." });
      expect(asked).toEqual(["answer"]);
    } finally { delete process.env.ANTHROPIC_API_KEY; setModelFetchForTests(null); }
  });
});
