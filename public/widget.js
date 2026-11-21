// The website chat. Add it to any page:
//   <script src="https://your-inbox.example/widget.js" data-chat-key="YOUR-KEY" async></script>
// Options, all optional, as more attributes on the same tag:
//   data-color="#0a7d4f"        the button and your own messages (six-digit colour; text turns dark on a light colour)
//   data-position="left"        which bottom corner (right is the default)
//   data-title="Ask Harbor Bikes"   the heading of the panel
//   data-greeting="Hi. Ask about orders, returns or repairs."   a first line shown when the chat opens
//   data-identity="TOKEN"       for a visitor signed in on your site: a token your SERVER made (see docs/chat-identity.md).
//                               The desk then shows who they are as checked, and they get the same chat on any device.
//   data-language="es"          the chat's own labels: en, es, fr or de; "auto" follows the visitor's browser
// The language option changes buttons and labels only. Answers come from your articles, in the language they are written in.
// No script on your site? Link to https://your-inbox.example/c/YOUR-KEY instead: the same chat as a plain page.
// Carried over from the parent engine's chat script. It talks only to the Inbox install it was loaded from,
// and puts every message on the page as text, never as HTML.
(function () {
  "use strict";
  var script = document.currentScript || (function () { var s = document.getElementsByTagName("script"); return s[s.length - 1]; })();
  var chatKey = script.getAttribute("data-chat-key") || "";
  var apiBase = script.src.replace(/\/widget\.js(\?.*)?$/, "");
  if (!chatKey) { console.warn("[Inbox] The chat script needs a data-chat-key attribute."); return; }

  // The same words as src/server/chatText.ts (a test keeps them the same).
  var TEXT = {
    en: { title: "Ask us a question", sub: "Answers come from our help articles. A person replies when they are not enough.", placeholder: "Type your question", send: "Send", open: "Open chat", close: "Close chat", failed: "That did not go through. Please try again.", check: "Check for a reply", you: "You", us: "Us" },
    es: { title: "Haga una pregunta", sub: "Las respuestas salen de nuestros artículos de ayuda. Una persona responde cuando no bastan.", placeholder: "Escriba su pregunta", send: "Enviar", open: "Abrir el chat", close: "Cerrar el chat", failed: "No se pudo enviar. Inténtelo de nuevo.", check: "Ver si hay respuesta", you: "Usted", us: "Nosotros" },
    fr: { title: "Posez-nous une question", sub: "Les réponses viennent de nos articles d'aide. Une personne répond quand ils ne suffisent pas.", placeholder: "Écrivez votre question", send: "Envoyer", open: "Ouvrir le chat", close: "Fermer le chat", failed: "Le message n'est pas parti. Veuillez réessayer.", check: "Voir s'il y a une réponse", you: "Vous", us: "Nous" },
    de: { title: "Stellen Sie uns eine Frage", sub: "Die Antworten stammen aus unseren Hilfeartikeln. Reichen sie nicht aus, antwortet ein Mensch.", placeholder: "Ihre Frage", send: "Senden", open: "Chat öffnen", close: "Chat schließen", failed: "Das hat nicht geklappt. Bitte versuchen Sie es noch einmal.", check: "Nach einer Antwort sehen", you: "Sie", us: "Wir" },
  };
  var opt = function (name) { return (script.getAttribute("data-" + name) || "").trim(); };
  var color = /^#[0-9a-fA-F]{6}$/.test(opt("color")) ? opt("color") : "#1f5eff";
  var side = opt("position") === "left" ? "left" : "right";
  var wanted = opt("language") === "auto" ? (navigator.language || "en") : opt("language");
  var T = TEXT[String(wanted || "en").toLowerCase().slice(0, 2)] || TEXT.en;
  var greeting = opt("greeting").slice(0, 300), title = opt("title").slice(0, 80) || T.title;
  // Dark text on a light colour, white on a dark one, so the button can always be read.
  var lum = (function (h) { var c = [1, 3, 5].map(function (i) { var v = parseInt(h.substr(i, 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; })(color);
  var ink = lum > 0.4 ? "#15181d" : "#fff";

  var style = document.createElement("style");
  style.textContent = [
    "#ibx-btn{position:fixed;bottom:24px;" + side + ":24px;z-index:99999;width:56px;height:56px;border-radius:50%;background:" + color + ";color:" + ink + ";border:none;cursor:pointer;box-shadow:0 4px 20px rgba(0,0,0,.25);font-size:22px}",
    "#ibx-panel{position:fixed;bottom:92px;" + side + ":24px;z-index:99998;width:340px;max-width:calc(100vw - 32px);max-height:480px;background:#fff;color:#15181d;border:1px solid #e3e6eb;border-radius:16px;box-shadow:0 8px 40px rgba(0,0,0,.2);display:none;flex-direction:column;overflow:hidden;font:14px/1.5 system-ui,-apple-system,'Segoe UI',sans-serif}",
    "#ibx-panel.ibx-open{display:flex}",
    "#ibx-head{padding:12px 16px;border-bottom:1px solid #e3e6eb;font-weight:600}",
    "#ibx-head small{display:block;font-weight:400;color:#667085}",
    "#ibx-msgs{flex:1;overflow-y:auto;padding:12px;display:flex;flex-direction:column;gap:8px;min-height:220px}",
    ".ibx-msg{max-width:85%;padding:8px 12px;border-radius:12px;white-space:pre-wrap;overflow-wrap:anywhere}",
    ".ibx-them{background:#eef1f6;align-self:flex-start}.ibx-me{background:" + color + ";color:" + ink + ";align-self:flex-end}.ibx-note{align-self:center;color:#667085;font-size:12px;text-align:center}",
    "#ibx-row{padding:10px 12px;border-top:1px solid #e3e6eb;display:flex;gap:8px}",
    "#ibx-input{flex:1;padding:8px 12px;border-radius:8px;border:1px solid #e3e6eb;font:inherit}",
    "#ibx-send{padding:8px 14px;border-radius:8px;background:" + color + ";color:" + ink + ";border:none;cursor:pointer;font:inherit}#ibx-send:disabled{opacity:.5}"
  ].join("");
  document.head.appendChild(style);

  function make(tag, id, text) { var n = document.createElement(tag); if (id) n.id = id; if (text) n.textContent = text; return n; }
  var btn = make("button", "ibx-btn", "?"); btn.setAttribute("aria-label", T.open);
  var panel = make("div", "ibx-panel"); panel.setAttribute("role", "dialog"); panel.setAttribute("aria-label", title);
  var head = make("div", "ibx-head", title);
  head.appendChild(make("small", "", T.sub));
  var msgs = make("div", "ibx-msgs"); msgs.setAttribute("aria-live", "polite");
  var row = make("div", "ibx-row");
  var input = make("input", "ibx-input"); input.type = "text"; input.placeholder = T.placeholder; input.maxLength = 800; input.setAttribute("aria-label", T.placeholder);
  var send = make("button", "ibx-send", T.send);
  if (greeting) { var hello = make("div", "", greeting); hello.className = "ibx-msg ibx-them"; msgs.appendChild(hello); }
  row.appendChild(input); row.appendChild(send);
  panel.appendChild(head); panel.appendChild(msgs); panel.appendChild(row);
  document.body.appendChild(btn); document.body.appendChild(panel);

  function newKey() { var abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789", k = ""; var r = new Uint8Array(24); (window.crypto || window.msCrypto).getRandomValues(r); for (var i = 0; i < 24; i++) k += abc.charAt(r[i] % abc.length); return k; }
  var store = "ibx-visitor-" + chatKey, visitorKey = "";
  try { visitorKey = window.localStorage.getItem(store) || ""; } catch (e) { visitorKey = ""; }
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(visitorKey)) { visitorKey = newKey(); try { window.localStorage.setItem(store, visitorKey); } catch (e) { /* private mode */ } }

  var identity = opt("identity");
  var lastId = 0, open = false, busy = false, poll = null;
  function add(kind, text) { var m = make("div", "", text); m.className = "ibx-msg " + kind; msgs.appendChild(m); msgs.scrollTop = msgs.scrollHeight; }
  function show(m) {
    if (m.id <= lastId) return;
    lastId = m.id;
    add(m.from === "customer" ? "ibx-me" : m.from === "system" ? "ibx-note" : "ibx-them", m.body);
  }
  function read() {
    return fetch(apiBase + "/api/public/chat?key=" + encodeURIComponent(chatKey) + "&visitorKey=" + encodeURIComponent(visitorKey) + "&after=" + lastId + (identity ? "&identity=" + encodeURIComponent(identity) : ""))
      .then(function (r) { return r.json(); }).then(function (d) { (d.messages || []).forEach(show); }).catch(function () { /* try again on the next tick */ });
  }
  btn.addEventListener("click", function () {
    open = !open; panel.classList.toggle("ibx-open", open); btn.textContent = open ? "×" : "?";
    btn.setAttribute("aria-label", open ? T.close : T.open);
    if (open) { input.focus(); read(); poll = setInterval(read, 4000); } else if (poll) { clearInterval(poll); poll = null; }
  });
  function submit() {
    var text = input.value.trim();
    if (!text || busy) return;
    busy = true; send.disabled = true; input.value = "";
    fetch(apiBase + "/api/public/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(identity ? { key: chatKey, visitorKey: visitorKey, message: text, identity: identity } : { key: chatKey, visitorKey: visitorKey, message: text }) })
      .then(function (r) { return r.json().then(function (d) { return { ok: r.ok, d: d }; }); })
      .then(function (res) { if (!res.ok) add("ibx-note", res.d.error || T.failed); return read(); })
      .catch(function () { add("ibx-note", T.failed); })
      .then(function () { busy = false; send.disabled = false; input.focus(); });
  }
  send.addEventListener("click", submit);
  input.addEventListener("keydown", function (e) { if (e.key === "Enter") submit(); });
})();
