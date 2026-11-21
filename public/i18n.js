// The desk's own labels in more than one language. English is the text in the code; another language is a table from
// the English words to that language. A label with no entry stays in English, so a half-finished table still works.
//
// Only fixed labels written in the code pass through T(). Nothing a customer or a colleague wrote is ever looked up
// here, so a customer who writes "Open" is not shown as having written "Abierto".
export const LANGS = { en: "English", es: "Español" };

export const DICT = {
  es: {
    // Top of the page
    "Conversations": "Conversaciones", "Customers": "Clientes", "Knowledge": "Conocimiento", "Reports": "Informes", "Sent": "Enviados", "Audit trail": "Registro de auditoría",
    "People and security": "Personas y seguridad", "Setup": "Configuración", "Sign out": "Cerrar sesión", "Sign in": "Iniciar sesión", "Email": "Correo", "Password": "Contraseña",
    "Sign in with your company account instead": "Entrar con la cuenta de su empresa", "Keyboard shortcuts": "Atajos de teclado", "Language": "Idioma",
    // The list
    "All": "Todas", "Mine": "Mías", "Unassigned": "Sin asignar", "Snoozed": "Pospuestas", "Junk": "Correo basura", "Any status": "Cualquier estado", "Not solved": "Sin resolver",
    "Open": "Abierta", "Waiting on us": "Esperando por nosotros", "Waiting on customer": "Esperando al cliente", "Solved": "Resuelta", "Closed": "Cerrada",
    "Search messages and customers": "Buscar mensajes y clientes", "Search": "Buscar", "Tag": "Etiqueta", "Pick a conversation.": "Elija una conversación.",
    "Website chat": "Chat del sitio web", "Text": "SMS", "Needs a person": "Necesita a una persona", "Draft waiting": "Borrador en espera", "Taken over": "Atendida por una persona",
    "Suggestion": "Sugerencia", "Target missed": "Plazo incumplido", "Target close": "Plazo cercano",
    // A conversation
    "Send": "Enviar", "Send this reply": "Enviar esta respuesta", "Send anyway": "Enviar de todos modos", "Undo send": "Deshacer el envío", "Undo": "Deshacer", "Cancel": "Cancelar",
    "Single-key shortcuts are on": "Los atajos de una sola tecla están activados", "What it did": "Qué hizo", "Days until the key ends": "Días hasta que caduque la clave", "Your own words": "Sus propias palabras", "Try it": "Probar", "A question a customer might ask": "Una pregunta que podría hacer un cliente", "Try a question": "Probar una pregunta", "Yes": "Sí", "OK": "Aceptar", "Click to dismiss": "Pulse para cerrar", "Getting started": "Primeros pasos", "Example desk": "Escritorio de ejemplo", "Skip to the content": "Saltar al contenido", "Sections": "Secciones", "Back": "Volver", "Back to the list": "Volver a la lista", "Reply": "Respuesta", "Your reply": "Su respuesta", "Your draft.": "Su borrador.", "Write a reply. It is sent only when you press Send.": "Escriba una respuesta. Solo se envía cuando usted pulsa Enviar.",
    "Draft written by the AI. Read it, change it if you like, then send.": "Borrador escrito por la IA. Léalo, cámbielo si quiere y envíelo.",
    "Satisfaction question. It goes only if you press Send.": "Pregunta de satisfacción. Solo se envía si usted pulsa Enviar.",
    "Draft left by another program through the API. Read it, change it if you like, then send.": "Borrador dejado por otro programa mediante la API. Léalo, cámbielo si quiere y envíelo.",
    "This person has asked not to be contacted on this channel. A reply will be refused.": "Esta persona pidió que no se la contacte por este canal. La respuesta será rechazada.",
    "Discard draft": "Descartar el borrador", "Ask the AI for a draft": "Pedir un borrador a la IA", "Insert a saved reply": "Insertar una respuesta guardada",
    "Add internal note": "Añadir nota interna", "Save note": "Guardar la nota", "Add a tag": "Añadir una etiqueta", "Summarise": "Resumir", "Merge into": "Fusionar con",
    "Fill a form": "Rellenar un formulario", "Action": "Acción", "Approve and run": "Aprobar y ejecutar", "Accept": "Aceptar", "Dismiss": "Descartar", "Why it landed here": "Por qué llegó aquí",
    "Answered from the knowledge base.": "Respondido con la base de conocimiento.", "This answer was wrong": "Esta respuesta era incorrecta", "Show with formatting": "Mostrar con formato",
    "Show quoted text": "Mostrar el texto citado", "Open the customer page": "Abrir la ficha del cliente", "email typed by the visitor, not checked": "correo escrito por el visitante, sin comprobar",
    "Write an article from this": "Escribir un artículo a partir de esto", "Customer": "Cliente", "AI answer": "Respuesta de la IA", "Team": "Equipo",
    "Delivered": "Entregado", "Read": "Leído", "Not delivered": "No entregado", "met": "cumplido", "on time": "a tiempo", "close": "cerca", "missed": "incumplido",
    "Low": "Baja", "Normal": "Normal", "High": "Alta", "Urgent": "Urgente",
    // Customers
    "Name": "Nombre", "Phone": "Teléfono", "Opted out": "No contactar", "Asked not to be contacted": "Pidieron que no se les contacte", "Nobody has asked not to be contacted.": "Nadie ha pedido que no se le contacte.",
    "Mark as opted out": "Marcar como no contactar", "Merge another customer into this one": "Fusionar otro cliente con este", "Undo the last merge": "Deshacer la última fusión",
    "Download everything held about this person": "Descargar todo lo que se guarda sobre esta persona", "Delete this person": "Eliminar a esta persona",
    // Knowledge
    "New article": "Artículo nuevo", "Title": "Título", "Body": "Texto", "Save article": "Guardar el artículo", "Clear": "Limpiar", "Edit": "Editar", "History": "Historial", "Restore": "Restaurar",
    "Import an article": "Importar un artículo", "Import page": "Importar la página", "Questions nobody could answer": "Preguntas que nadie supo responder", "Answers marked as wrong": "Respuestas marcadas como incorrectas",
    "Write the article": "Escribir el artículo", "Done": "Hecho", "No answers are waiting for review.": "No hay respuestas pendientes de revisión.",
    // Reports, sent, audit
    "Show": "Mostrar", "Download the event log (CSV)": "Descargar el registro de eventos (CSV)", "The same numbers as tables": "Los mismos números en tablas", "Review AI answers by sample": "Revisar por muestreo las respuestas de la IA",
    "Pick 10 answers to review": "Elegir 10 respuestas para revisar", "Right": "Correcta", "Wrong": "Incorrecta", "Nothing has been sent yet.": "Todavía no se ha enviado nada.",
    "Check the trail has not been changed": "Comprobar que el registro no ha sido modificado", "Download the trail with its hashes": "Descargar el registro con sus huellas",
    "When": "Cuándo", "Who": "Quién", "What": "Qué", "Conversation": "Conversación", "Detail": "Detalle",
    // People and security
    "Your sign-in": "Su inicio de sesión", "Set up two-step sign-in": "Activar el inicio de sesión en dos pasos", "Turn it on": "Activar", "Turn two-step sign-in off": "Desactivar los dos pasos",
    "Change my password": "Cambiar mi contraseña", "Current password": "Contraseña actual", "New password": "Contraseña nueva", "Change it": "Cambiarla", "Sign me out everywhere": "Cerrar mi sesión en todas partes",
    "People": "Personas", "Add person": "Añadir persona", "First password": "Primera contraseña", "What each role may do": "Qué puede hacer cada función", "Single sign-on": "Inicio de sesión único",
    "Sessions": "Sesiones", "API keys": "Claves de API", "Make a key": "Crear una clave", "Switch off": "Desactivar", "No keys yet.": "Todavía no hay claves.",
    "How long conversations are kept": "Cuánto tiempo se guardan las conversaciones", "days": "días", "Save": "Guardar", "Forever": "Para siempre",
    // Labels read out by screen readers
    "Attach files": "Adjuntar archivos", "Send at": "Enviar a las", "Internal note": "Nota interna", "Saved replies": "Respuestas guardadas", "Six-digit code": "Código de seis dígitos", "Role": "Función",
    "Issuer address": "Dirección del emisor", "Client id": "Identificador de cliente", "Client secret": "Secreto de cliente", "Minutes": "Minutos", "Allowed networks": "Redes permitidas",
    "What uses this key": "Qué usa esta clave", "Days": "Días", "Tone": "Tono", "Never say": "No decir nunca", "Always a person": "Siempre una persona", "Time zone": "Zona horaria", "Holidays": "Festivos",
    "Team name": "Nombre del equipo", "Rule name": "Nombre de la regla", "Words": "Palabras", "Channel": "Canal", "Email domain": "Dominio de correo", "Send to team": "Enviar al equipo",
    "Set priority": "Fijar la prioridad", "Add tag": "Añadir etiqueta", "Your signature": "Su firma", "Where the file came from": "De dónde viene el archivo", "Export file": "Archivo exportado",
    "Your own addresses": "Sus propias direcciones",
    // Keyboard help
    "Keyboard": "Teclado", "Next and previous conversation": "Conversación siguiente y anterior", "Write in the reply box": "Escribir en el cuadro de respuesta",
    "Send the reply (this is your yes)": "Enviar la respuesta (este es su sí)", "Leave the box you are typing in": "Salir del cuadro en el que escribe", "Mark solved": "Marcar como resuelta",
    "Assign to me": "Asignármela", "Add an internal note": "Añadir una nota interna", "Show this list": "Mostrar esta lista", "Close": "Cerrar",
  },
};

const stored = () => { try { return globalThis.localStorage?.getItem("ibx-lang") || ""; } catch { return ""; } };
let lang = (() => { const want = stored() || String(globalThis.navigator?.language || "en").slice(0, 2).toLowerCase(); return LANGS[want] ? want : "en"; })();

export const currentLang = () => lang;
/** For tests and for the picker. The picker reloads the page afterwards so every label is drawn again. */
export function setLang(next) { lang = LANGS[next] ? next : "en"; try { globalThis.localStorage?.setItem("ibx-lang", lang); } catch { /* private mode */ } return lang; }
/** A fixed label, in the chosen language when the table has it, in English when it does not. */
export const T = (english) => (lang !== "en" && DICT[lang] && Object.prototype.hasOwnProperty.call(DICT[lang], english) ? DICT[lang][english] : english);
/** A table of labels (statuses, channels) read through T. */
export const labels = (table) => new Proxy(table, { get: (o, k) => (typeof o[k] === "string" ? T(o[k]) : o[k]) });

/** Translate the fixed text already in the page: buttons, headings, labels, column heads, placeholders. Run once, before any data is shown. */
export function translatePage(root = globalThis.document) {
  if (!root || lang === "en") return;
  root.documentElement?.setAttribute("lang", lang);
  for (const n of root.querySelectorAll("button, h1, h2, h3, th, td, option, a, span, p, strong, summary")) if (!n.children.length && n.textContent.trim()) { const said = n.textContent.trim(), t = T(said); if (t !== said) n.textContent = t; }
  for (const n of root.querySelectorAll("label")) for (const c of n.childNodes) if (c.nodeType === 3 && c.textContent.trim()) { const said = c.textContent.trim(), t = T(said); if (t !== said) c.textContent = c.textContent.replace(said, t); }
  for (const n of root.querySelectorAll("[placeholder], [aria-label], [title]")) for (const a of ["placeholder", "aria-label", "title"]) { const v = n.getAttribute(a); if (v && T(v) !== v) n.setAttribute(a, T(v)); }
}
