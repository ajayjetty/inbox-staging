/**
 * The words of the chat's own buttons and labels, in the languages it ships with. This is the frame around the
 * conversation only. Answers come from the business's articles, in whatever language those are written.
 * The chat script (public/widget.js) carries its own copy so it stays one file; a test keeps the two the same.
 */
export const CHAT_TEXT = {
  en: { title: "Ask us a question", sub: "Answers come from our help articles. A person replies when they are not enough.", placeholder: "Type your question", send: "Send", open: "Open chat", close: "Close chat", failed: "That did not go through. Please try again.", check: "Check for a reply", you: "You", us: "Us" },
  es: { title: "Haga una pregunta", sub: "Las respuestas salen de nuestros artículos de ayuda. Una persona responde cuando no bastan.", placeholder: "Escriba su pregunta", send: "Enviar", open: "Abrir el chat", close: "Cerrar el chat", failed: "No se pudo enviar. Inténtelo de nuevo.", check: "Ver si hay respuesta", you: "Usted", us: "Nosotros" },
  fr: { title: "Posez-nous une question", sub: "Les réponses viennent de nos articles d'aide. Une personne répond quand ils ne suffisent pas.", placeholder: "Écrivez votre question", send: "Envoyer", open: "Ouvrir le chat", close: "Fermer le chat", failed: "Le message n'est pas parti. Veuillez réessayer.", check: "Voir s'il y a une réponse", you: "Vous", us: "Nous" },
  de: { title: "Stellen Sie uns eine Frage", sub: "Die Antworten stammen aus unseren Hilfeartikeln. Reichen sie nicht aus, antwortet ein Mensch.", placeholder: "Ihre Frage", send: "Senden", open: "Chat öffnen", close: "Chat schließen", failed: "Das hat nicht geklappt. Bitte versuchen Sie es noch einmal.", check: "Nach einer Antwort sehen", you: "Sie", us: "Wir" },
} as const;
export type ChatLang = keyof typeof CHAT_TEXT;
export const chatLang = (v: unknown): ChatLang => { const two = String(v ?? "").toLowerCase().slice(0, 2); return (two in CHAT_TEXT ? two : "en") as ChatLang; };
