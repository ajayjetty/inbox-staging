import { renderChart } from "/chart.js";
import { T, labels, LANGS, currentLang, setLang, translatePage } from "/i18n.js";
import { whatIsNew, singleKeysOn, setSingleKeys } from "/announce.js";
// The inbox screen. Plain JavaScript, no build step. Text from customers is always put on the page with
// textContent, never as HTML.
const $ = (s) => document.querySelector(s);
const el = (tag, props = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === "class") n.className = v; else if (k === "text") n.textContent = v;
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v); else if (v !== false && v != null) n.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) n.append(kid);
  return n;
};
// `background` marks a request the desk makes by itself (a refresh on a timer). The server answers it but does not
// count it as you using the desk, so the idle time-out still works with the desk left open.
async function api(path, body, background = false) {
  const extra = background ? { "x-inbox-background": "1" } : {};
  const res = await fetch(path, body === undefined ? { headers: extra } : { method: "POST", headers: { "content-type": "application/json", "x-inbox": "1", ...extra }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== "/api/login") { showSignIn(); throw new Error("signed out"); }
  if (!res.ok) throw new Error(data.error || "Something went wrong.");
  return data;
}
const when = (t) => new Date(t).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
const CHANNEL = new Proxy({ web: "Website chat", email: "Email", "text": "Text", whatsapp: "WhatsApp" }, { get: (o, k) => (o[k] ? T(o[k]) : typeof k === "string" ? k.charAt(0).toUpperCase() + k.slice(1) : k) });
const DELIVERY = labels({ sent: "Sent", delivered: "Delivered", read: "Read", failed: "Not delivered" });
const SENDER = labels({ customer: "Customer", ai: "AI answer", person: "Team", system: "" });

let me = null, openId = null, timer = null, openStatus = null, quietPrefill = null;

function showSignIn(why) { const was = !$("#desk").hidden; $("#desk").hidden = true; $("#signin").hidden = false; clearInterval(timer); clearInterval(idleTimer); const d = $("#ask"); if (d && d.open) d.close(); if (was && why !== false) $("#signin-error").textContent = "You were signed out. If you had not used the desk for a while, that is the idle time-out. Sign in again to carry on."; }
// Questions and notices in the page itself, in place of the browser's own pop-up boxes: they can be read by a
// screen reader as a labelled dialog, they keep keyboard focus inside while open, Esc cancels, and focus goes back to
// where it was. One dialog at a time.
function openAsk(build) {
  return new Promise((resolve) => {
    const d = $("#ask"), back = document.activeElement;
    let answer = null;
    const done = (v) => { answer = v; d.close(); };
    d.replaceChildren(...build(done));
    d.onclose = () => { d.replaceChildren(); if (back && back.focus) back.focus(); resolve(answer); };
    d.showModal();
    const first = d.querySelector("[data-first]") || d.querySelector("input, textarea, button");
    if (first) first.focus();
  });
}
/** A yes or no question. Resolves true only on the yes button. */
function askYes(question) {
  return openAsk((done) => [el("p", { id: "ask-q", text: question, style: "white-space:pre-wrap" }),
    el("div", { class: "row", style: "justify-content:flex-end" }, el("button", { text: T("Cancel"), "data-first": true, onclick: () => done(false) }), el("button", { class: "primary", text: T("Yes"), onclick: () => done(true) }))]).then((v) => v === true);
}
/** A question answered in words. Resolves to the text, or null when cancelled. */
function askText(question, value = "") {
  return openAsk((done) => {
    const box = el("input", { "aria-labelledby": "ask-q", "data-first": true, style: "width:100%" }); box.value = value;
    box.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); done(box.value); } });
    return [el("p", { id: "ask-q", text: question, style: "white-space:pre-wrap" }), box,
      el("div", { class: "row", style: "justify-content:flex-end;margin-top:10px" }, el("button", { text: T("Cancel"), onclick: () => done(null) }), el("button", { class: "primary", text: T("OK"), onclick: () => done(box.value) }))];
  });
}
/** A choice between a few named things. Resolves to the chosen key, or null. */
function askChoice(question, choices) {
  return openAsk((done) => [el("p", { id: "ask-q", text: question }),
    el("div", { class: "row", style: "justify-content:flex-end" }, el("button", { text: T("Cancel"), onclick: () => done(null) }), choices.map(([key, label], i) => el("button", { class: "primary", text: label, "data-first": i === 0, onclick: () => done(key) })))]);
}
/** Tell the person something without stopping them: a line at the top that a screen reader speaks, gone after a while or on a click. */
function say(message) {
  const box = $("#notices"), line = el("div", { class: "notice", role: "alert", tabindex: "0", title: T("Click to dismiss"), text: String(message ?? ""), onclick: () => line.remove() });
  box.append(line);
  setTimeout(() => line.remove(), 12000);
}

// A table or code box that scrolls sideways on a narrow screen must be reachable by keyboard, or its hidden part cannot be read.
function markScrollers() {
  for (const box of document.querySelectorAll("#desk table, #desk pre.code")) {
    if (box.scrollWidth > box.clientWidth + 1) { if (!box.hasAttribute("tabindex")) { box.setAttribute("tabindex", "0"); box.dataset.scrollStop = "1"; } }
    else if (box.dataset.scrollStop) { box.removeAttribute("tabindex"); delete box.dataset.scrollStop; }
  }
}
{ let waiting = false; const soon = () => { if (waiting) return; waiting = true; requestAnimationFrame(() => { waiting = false; markScrollers(); }); };
  new MutationObserver(soon).observe($("#desk"), { childList: true, subtree: true, attributeFilter: ["hidden"] }); addEventListener("resize", soon); }

// The desk's own labels in the chosen language. Done once, before any customer data is on the page.
translatePage();
// A way past the header for someone using the keyboard: the first Tab stop on the page.
{ const skip = $("#skip"); if (skip) skip.addEventListener("click", (e) => { e.preventDefault(); const main = document.querySelector("#desk main:not([hidden])") || $("#signin-form"); if (main) { main.setAttribute("tabindex", "-1"); main.focus(); } }); }
{ const pick = $("#lang"); if (pick) { pick.replaceChildren(...Object.entries(LANGS).map(([code, name]) => el("option", { value: code, text: name, selected: code === currentLang() }))); pick.addEventListener("change", () => { setLang(pick.value); location.reload(); }); } }
async function start() {
  try { me = await api("/api/me"); } catch { return showSignIn(); }
  $("#signin").hidden = true; $("#desk").hidden = false;
  $("#account").textContent = `${me.account} · ${me.name}`;
  const live = me.sending === "live";
  $("#mode").textContent = live ? "Live sending" : "Catcher: nothing leaves this machine";
  $("#mode").className = live ? "pill warn" : "pill";
  await loadList();
  clearInterval(timer);
  timer = setInterval(() => { if (!$("#tab-conversations").hidden) loadList(true).catch(() => {}); }, 5000);
  watchIdle();
}

// The idle time-out. Twice a minute the desk asks how long the session has left (asking does not extend it). With
// two minutes to go it says so and offers to stay. Anything you do on the page counts as use, told to the server at
// most once a minute. If nothing is done, the session ends and the sign-in page says why.
let idleTimer = null, idleAsked = false, lastUse = 0;
function watchIdle() {
  clearInterval(idleTimer);
  const check = async () => {
    const s = await api("/api/desk/session", undefined, true).catch(() => null);
    if (!s || s.endsInSeconds == null || idleAsked) return;
    if (s.endsInSeconds <= 120) {
      idleAsked = true;
      const mins = s.idleMinutes;
      const stay = await askYes(`You have not used the desk for a while. To keep it safe you will be signed out soon (this account signs people out after ${mins} minutes without use).\n\nStay signed in?`);
      idleAsked = false;
      if (stay) await api("/api/desk/session/stay", {}).catch(() => {});
    }
  };
  idleTimer = setInterval(check, 30000);
}
for (const kind of ["keydown", "pointerdown"]) document.addEventListener(kind, () => {
  if ($("#desk").hidden || Date.now() - lastUse < 60000) return;
  lastUse = Date.now(); api("/api/desk/session/stay", {}).catch(() => {});
}, { passive: true });

$("#signin-form").addEventListener("submit", async (e) => {
  e.preventDefault(); $("#signin-error").textContent = "";
  // Not through api(): a 401 here can mean "now type your code", which is not an error to show as one.
  const res = await fetch("/api/login", { method: "POST", headers: { "content-type": "application/json", "x-inbox": "1" }, body: JSON.stringify({ email: $("#email").value, password: $("#password").value, code: $("#code").value.trim() || undefined }) });
  const data = await res.json().catch(() => ({}));
  if (res.ok) { $("#password").value = ""; $("#code").value = ""; $("#code-row").hidden = true; return start(); }
  if (data.needCode) { $("#code-row").hidden = false; $("#code").focus(); }
  $("#signin-error").textContent = data.error || "Something went wrong.";
});
$("#sso-go").addEventListener("click", async () => {
  $("#signin-error").textContent = "";
  if (!$("#email").value.trim()) { $("#signin-error").textContent = "Type your work email first."; return $("#email").focus(); }
  try { location.href = (await api("/api/sso/start", { email: $("#email").value.trim() })).url; } catch (err) { $("#signin-error").textContent = err.message; }
});
$("#signout").addEventListener("click", async () => { await api("/api/logout", {}).catch(() => {}); openId = null; showSignIn(false); });

for (const b of document.querySelectorAll(".tab")) b.addEventListener("click", () => {
  document.body.classList.remove("show-thread");
  for (const t of document.querySelectorAll(".tab")) { t.classList.toggle("on", t === b); if (t === b) t.setAttribute("aria-current", "page"); else t.removeAttribute("aria-current"); }
  for (const m of document.querySelectorAll("main")) m.hidden = m.id !== `tab-${b.dataset.tab}`;
  ({ knowledge: async () => { await loadArticles(); await loadWordList().catch(() => {}); }, sent: loadSent, audit: loadAudit, setup: loadSetup, security: loadSecurity, conversations: loadList, customers: loadCustomers, reports: loadReports })[b.dataset.tab]().catch((e) => say(e.message));
});

const TARGET = labels({ met: "met", ok: "on time", warning: "close", missed: "missed" });
const STATUS = labels({ open: "Open", waiting_us: "Waiting on us", waiting_customer: "Waiting on customer", solved: "Solved", closed: "Closed" });
let team = [], savedReplies = [], listIds = [], lastMerge = null, presenceTimer = null;
function filterQuery() {
  const p = new URLSearchParams();
  for (const [k, id] of [["q", "#f-q"], ["view", "#f-view"], ["status", "#f-status"], ["tag", "#f-tag"]]) { const v = $(id).value.trim(); if (v && v !== "all") p.set(k, v); }
  const s = p.toString();
  return s ? `?${s}` : "";
}
let filterTimer = null;
$("#filters").addEventListener("submit", (e) => e.preventDefault());
$("#filters").addEventListener("input", () => { clearTimeout(filterTimer); filterTimer = setTimeout(() => loadList(true).catch(() => {}), 250); });

function targetTag(t) {
  if (!t) return null;
  const worst = [t.firstReply, t.resolve].filter(Boolean).map((x) => x.state);
  if (worst.includes("missed")) return el("span", { class: "tag urgent", text: T("Target missed") });
  if (worst.includes("warning")) return el("span", { class: "tag warn", text: T("Target close") });
  return null;
}
let teams = [], lastDrawn = null;
async function loadList(quiet) {
  if (!team.length) { team = (await api("/api/desk/team")).team; savedReplies = (await api("/api/desk/saved-replies")).replies; }
  teams = (await api("/api/desk/teams", undefined, !!quiet)).teams;
  const { conversations } = await api(`/api/desk/conversations${filterQuery()}`, undefined, !!quiet);
  const list = $("#list");
  // The list is redrawn every few seconds. Someone moving through it by keyboard must not lose their place:
  // remember which conversation had the focus and how far the list was scrolled, and put both back.
  const focusedId = document.activeElement && document.activeElement.closest ? document.activeElement.closest("#list li")?.dataset.id : null, scrolled = list.parentElement.scrollTop;
  list.replaceChildren(...conversations.map((c) => el("li", { class: `${c.unread ? "unread " : ""}${c.id === openId ? "on" : ""}`, tabindex: "0", role: "button", "data-id": String(c.id), "aria-current": c.id === openId ? "true" : false,
    onclick: () => openConversation(c.id), onkeydown: (e) => { if (e.key === "Enter") openConversation(c.id); } },
    el("div", { class: "who" }, el("span", { text: c.who }), el("span", { class: "tag", text: CHANNEL[c.channel] }),
      c.needsPerson && el("span", { class: "tag warn", text: T("Needs a person") }),
      c.waitingDraft && el("span", { class: "tag ok", text: T("Draft waiting") }),
      c.takenOver && el("span", { class: "tag", text: T("Taken over") }),
      (c.priority === "high" || c.priority === "urgent") && el("span", { class: `tag ${c.priority}`, text: c.priority === "urgent" ? "Urgent" : "High" }),
      targetTag(c.targets), c.hasSuggestion && el("span", { class: "tag", text: T("Suggestion") }), c.csat && el("span", { class: "tag ok", text: `Rated ${c.csat} of 5` })),
    el("div", { class: "last", text: `${({ ai: "AI: ", person: "Team: " })[c.lastFrom] || ""}${c.last}` }),
    el("div", { class: "muted small", text: `${STATUS[c.status] || c.status} · ${c.assignedTo ? (team.find((u) => u.id === c.assignedTo)?.name || "Assigned") : "Unassigned"} · ${when(c.at)}${c.tags.length ? ` · ${c.tags.join(", ")}` : ""}${c.snoozedUntil ? ` · snoozed until ${when(c.snoozedUntil)}` : ""}` }))));
  // One sentence for a screen reader when something arrived since the last draw, and silence otherwise.
  { const said = whatIsNew(lastDrawn, conversations); if (said) $("#announce").textContent = said; lastDrawn = conversations.map((c) => ({ id: c.id, who: c.who, at: c.at, unread: c.unread, needsPerson: c.needsPerson })); }
  listIds = conversations.map((c) => c.id);
  if (openId == null && !conversations.length && !filterQuery()) showFirstRun().catch(() => {});
  if (focusedId) { const again = list.querySelector(`li[data-id="${focusedId}"]`); if (again) again.focus({ preventScroll: true }); list.parentElement.scrollTop = scrolled; }
  if (!conversations.length) list.append(el("li", { class: "muted", role: "note", text: filterQuery() ? "Nothing matches." : "No conversations yet." }));
  // On a wide screen the first conversation is opened for you. On a phone you start at the list.
  if (!quiet && openId == null && conversations[0]) { await openConversation(conversations[0].id); document.body.classList.remove("show-thread"); }
}

let notice = null;
async function openConversation(id, keepNotice) {
  if (!keepNotice) notice = null;
  // Do not redraw over words a person is typing.
  openId = id;
  // On a phone the list makes way for the conversation; the Back button brings the list back.
  document.body.classList.add("show-thread");
  const { conversation: c, messages, drafts, optedOut, tags, notes, targets, ruleLog, actions } = await api(`/api/desk/conversations/${id}`);
  const again = async () => { await openConversation(id); };
  const post = async (path, body) => { const out = await api(`/api/desk/conversations/${id}/${path}`, body); if (out.ok === false) say(out.why || "That did not work."); await again(); };
  const who = c.visitor_name || c.visitor_email || c.visitor_phone || "A visitor";
  const draft = drafts[0];
  const box = el("textarea", { id: "reply", "aria-label": T("Reply"), placeholder: T("Write a reply. It is sent only when you press Send.") });
  box.value = notice && notice.keep ? notice.keep : draft ? draft.body : "";
  box.addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send.click(); } });
  box.addEventListener("input", () => showSize());
  let sendAnyway = false, noteMode = false;
  const lastCc = ([...messages].reverse().find((m) => m.sender === "customer") || {}).cc || [];
  const ccBoxes = lastCc.map((a) => { const b = el("input", { type: "checkbox", value: a }); b.checked = true; return { b, row: el("label", { class: "row", style: "margin:0 8px 0 0;font-weight:400" }, b, ` ${a}`) }; });
  const fileInput = el("input", { type: "file", multiple: true, "aria-label": T("Attach files"), style: "width:auto" });
  const laterInput = el("input", { type: "datetime-local", "aria-label": T("Send at"), style: "width:auto" });
  if (quietPrefill) { laterInput.value = quietPrefill; quietPrefill = null; }
  const sizeNote = el("span", { class: "muted", role: "status" });
  let sizeTimer = null;
  const showSize = () => { clearTimeout(sizeTimer); sizeTimer = setTimeout(async () => {
    if (c.channel !== "text" || !box.value.trim()) { sizeNote.textContent = ""; return; }
    const z = await api("/api/desk/text-size", { text: box.value }).catch(() => null); if (!z) return;
    sizeNote.textContent = `${z.characters} characters, ${z.parts} part${z.parts === 1 ? "" : "s"}${z.unusual.length ? `. "${z.unusual.join(" ")}" makes each part shorter` : ""}${z.parts > 10 ? ". Too long to send" : ""}`;
  }, 300); };
  const emailExtras = async () => {
    if (c.channel === "web") return {};
    const files = [];
    for (const f of fileInput.files) { const bytes = new Uint8Array(await f.arrayBuffer()); let bin = ""; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); files.push({ name: f.name, mime: f.type, contentBase64: btoa(bin) }); }
    return { ...(c.channel === "email" ? { cc: ccBoxes.filter((x) => x.b.checked).map((x) => x.b.value) } : {}), ...(files.length ? { files } : {}), ...(laterInput.value ? { sendAt: new Date(laterInput.value).toISOString() } : {}) };
  };
  const noteBox = el("textarea", { id: "note", "aria-label": T("Internal note"), placeholder: T("Internal note. The customer never sees it.") });
  const saveNote = async () => { const body = noteBox.value.trim(); if (!body) return; await post("notes", { body }); };
  noteBox.addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); saveNote(); } });
  const noteRow = el("div", { class: "note-row", hidden: true }, noteBox, el("div", { class: "row", style: "margin-top:8px" },
    el("button", { class: "primary", text: T("Save note"), onclick: saveNote }), el("button", { text: T("Cancel"), onclick: () => { noteMode = false; draw(); } }),
    el("span", { class: "muted small", text: T("A note is for the team. It cannot be sent.") })));
  const draw = () => { noteRow.hidden = !noteMode; if (noteMode) noteBox.focus(); };
  const send = el("button", { class: "primary", id: "send", text: draft ? T("Send this reply") : T("Send"), onclick: async () => {
    send.disabled = true;
    try {
      const body = box.value.trim();
      const extras = await emailExtras();
      const out = draft ? await api(`/api/desk/drafts/${draft.id}/send`, { body, sendAnyway, ...extras }) : await api(`/api/desk/conversations/${id}/reply`, { body, sendAnyway, ...extras });
      sendAnyway = false;
      if (out.scheduledFor) { notice = { ok: true, text: `It will be sent ${when(out.scheduledFor)}. Nothing has left yet.`, undoSend: out.draftId }; await openConversation(id, true); await loadList(true); return; }
      if (out.collision) { notice = { ok: false, text: out.refused, keep: body, anyway: true }; await openConversation(id, true); return; }
      notice = out.sent ? { ok: true, text: (out.droppedCopies && out.droppedCopies.length ? `Not copied (opted out or bounced): ${out.droppedCopies.join(", ")}. ` : "") + (c.channel === "web" ? "Sent to the visitor's chat." : `Sent by ${out.carrier === "catcher" ? "the local catcher (see the Sent tab; nothing left this machine)" : out.carrier}.`) }
        : { ok: !!out.already, text: out.quietUntil ? `It is quiet hours for this customer until ${when(out.quietUntil)}. Set "Send at" to that time and press Send again.` : out.refused || "Nothing was sent." };
      if (out.quietUntil) { const d = new Date(new Date(out.quietUntil).getTime() + 60000); notice.keep = body; quietPrefill = new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); }
    } catch (err) { notice = { ok: false, text: err.message }; }
    await openConversation(id, true); await loadList(true);
  } });
  const composer = el("div", { class: "composer" },
    notice && el("div", { class: `notice ${notice.ok ? "ok" : ""}`, role: "status" }, notice.text,
      notice.anyway && el("button", { style: "margin-left:8px", text: T("Send anyway"), onclick: () => { sendAnyway = true; send.click(); } }),
      notice.undoSend && el("button", { style: "margin-left:8px", text: T("Undo send"), onclick: async () => { const out = await api(`/api/desk/drafts/${notice.undoSend}/undo`, {}); notice = { ok: out.ok, text: out.ok ? "Taken back. It is a draft again and nothing was sent." : out.why }; await openConversation(id, true); await loadList(true); } }),
      notice.undo && el("button", { style: "margin-left:8px", text: T("Undo"), onclick: async () => { const out = await api(`/api/desk/merges/${notice.undo}/undo`, {}); notice = { ok: out.ok, text: out.ok ? "The merge was undone." : out.why }; await openConversation(id, true); await loadList(true); } })),
    optedOut && el("div", { class: "notice", text: T("This person has asked not to be contacted on this channel. A reply will be refused.") }),
    el("div", { class: "draft-label" },
      el("span", { text: T(draft ? (draft.made_by === "model" ? "Draft written by the AI. Read it, change it if you like, then send." : draft.made_by === "system" ? "Satisfaction question. It goes only if you press Send." : draft.made_by === "api" ? "Draft left by another program through the API. Read it, change it if you like, then send." : "Your draft.") : "Your reply") }),
      draft && draft.translated_to && el("span", { class: "tag warn", title: `The answer was written and checked in English, then translated by the model. The translation was not checked, except that it keeps every number. The checked English: ${draft.checked_text}`, text: `Translated by the model into ${({ es: "Spanish", fr: "French", de: "German" })[draft.translated_to] || draft.translated_to}. Read it before you send.` }),
      draft && draft.source_title && el("span", { class: "tag ok", text: `From the article: ${draft.source_title}` }),
      draft && draft.files && draft.files.length > 0 && el("span", { class: "tag", text: `Attached: ${draft.files.map((f) => f.filename).join(", ")}` }),
      draft && draft.made_by === "model" && !draft.source_title && el("span", { class: "tag warn", text: T("No article covered this. Check the wording.") })),
    draft && draft.unsupported && draft.unsupported.length > 0 && el("div", { class: "notice" }, "Not found in your articles. Check before sending:", el("ul", {}, draft.unsupported.map((u) => el("li", { text: u })))),
    savedReplies.length > 0 && el("div", { class: "row tools" }, el("select", { "aria-label": T("Saved replies"), onchange: async (e) => {
      const rid = Number(e.target.value); e.target.value = "";
      if (!rid) return;
      const out = await api(`/api/desk/saved-replies/${rid}/fill`, { conversationId: id });
      if (out.ok === false) return say(out.why);
      box.value = out.text; box.focus();
      if (out.missing.length) say(`Fill in before sending: ${out.missing.join(", ")}`);
    } }, el("option", { value: "", text: T("Insert a saved reply") }), savedReplies.map((r) => el("option", { value: r.id, text: r.title })))),
    noteRow,
    box,
    c.channel !== "web" && el("div", { class: "row small", style: "margin-top:8px" },
      c.channel === "email" && lastCc.length > 0 && el("span", {}, "Copy: ", ccBoxes.map((x) => x.row)),
      el("label", { class: "row", style: "margin:0;font-weight:400" }, c.channel === "email" ? "Attach " : "Pictures ", fileInput),
      el("label", { class: "row", style: "margin:0;font-weight:400" }, "Send at ", laterInput),
      c.channel === "text" && sizeNote),
    el("div", { class: "row", style: "margin-top:8px" }, send,
      draft && el("button", { class: "danger", text: T("Discard draft"), onclick: async () => { await api(`/api/desk/drafts/${draft.id}/discard`, {}); await openConversation(id); await loadList(true); } }),
      !draft && c.channel !== "web" && el("button", { text: T("Ask the AI for a draft"), onclick: async () => { await api(`/api/desk/conversations/${id}/draft`, {}); await openConversation(id); await loadList(true); } }),
      el("span", { class: "spacer" }),
      el("span", { class: "muted small", text: c.channel === "email" ? `Goes by email to ${c.visitor_email || "?"}` : c.channel === "web" ? "Goes into the visitor's chat window" : `Goes by ${CHANNEL[c.channel]} to ${c.visitor_phone || c.visitor_key}` })));
  const items = [...messages, ...notes.map((n) => ({ ...n, sender: "note" }))].sort((x, y) => new Date(x.created_at) - new Date(y.created_at));
  const msgs = el("div", { class: "msgs" }, items.map((m) => m.sender === "note"
    ? el("div", { class: "msg note" }, el("span", { class: "meta", text: `Internal note by ${m.author} · ${when(m.created_at)} · never sent to the customer` }), m.body)
    : el("div", { class: `msg ${m.sender}` },
    SENDER[m.sender] && el("span", { class: "meta", text: `${SENDER[m.sender]} · ${when(m.created_at)}` }),
    m.body,
    m.source_passage && el("span", { class: "src", text: T("Answered from the knowledge base.") }),
    m.sender === "ai" && el("button", { class: "linkish small", style: "display:block;margin-top:4px", text: T("This answer was wrong"), onclick: async () => {
      const reason = await askText("What was wrong with it? (optional)");
      if (reason === null) return;
      const out = await api(`/api/desk/messages/${m.id}/wrong`, { reason });
      notice = { ok: out.ok, text: out.ok ? "Added to the review list on the Knowledge tab." : out.why }; await openConversation(id, true);
    } }),
    m.note && el("span", { class: "src", text: m.note }),
    m.cc && m.cc.length > 0 && el("span", { class: "src", text: `Copied: ${m.cc.join(", ")}` }),
    m.sender === "person" && m.delivery && c.channel !== "web" && c.channel !== "email" && el("span", { class: "src", text: `${DELIVERY[m.delivery] || m.delivery}${m.delivery_note ? ` (${m.delivery_note})` : ""}` }),
    m.media && m.media.length > 0 && el("span", { class: "src" }, "Pictures held by the carrier: ", m.media.map((p, i) => el("a", { href: p.url, target: "_blank", rel: "noopener noreferrer", style: "margin-right:10px", text: `Picture ${i + 1}` }))),
    m.files && m.files.length > 0 && el("span", { class: "src" }, "Files: ", m.files.map((f) => el("a", { href: `/api/desk/attachments/${f.id}`, style: "margin-right:10px", text: `${f.filename} (${Math.max(1, Math.round(f.size / 1024))} KB)` }))),
    (m.html_safe || m.full_body) && el("span", { class: "src" },
      m.html_safe && el("button", { class: "linkish small", text: T("Show with formatting"), onclick: (e) => {
        // The cleaned mail is shown in a frame with every power switched off: no scripts, no forms, no network.
        const frame = el("iframe", { sandbox: "", title: T("The email with its formatting"), style: "width:100%;height:260px;border:1px solid var(--line);border-radius:8px;background:#fff;margin-top:6px" });
        frame.srcdoc = `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><body style="font:14px system-ui;color:#15181d">${m.html_safe}`;
        e.target.replaceWith(frame);
      } }),
      m.full_body && el("button", { class: "linkish small", style: "margin-left:10px", text: T("Show quoted text"), onclick: (e) => e.target.replaceWith(el("pre", { style: "white-space:pre-wrap;font:inherit;color:var(--muted);margin:6px 0 0", text: m.full_body })) })))));
  const sel = (label, options, value, onchange) => el("select", { "aria-label": label, onchange: (e) => onchange(e.target.value) }, options.map(([v, text]) => el("option", { value: v, text, selected: String(v) === String(value) })));
  const tagBox = el("input", { id: "add-tag", placeholder: T("Add a tag"), "aria-label": T("Add a tag"), size: "10", onkeydown: (e) => { if (e.key === "Enter" && e.target.value.trim()) post("tags", { tag: e.target.value }); } });
  const bar = el("div", { class: "ticket-bar" },
    sel("Status", Object.entries(STATUS), c.status, (v) => post("status", { status: v })),
    sel("Assigned to", [["", "Unassigned"], ...team.map((u) => [u.id, u.name])], c.assigned_to ?? "", (v) => post("assign", { userId: v ? Number(v) : null })),
    teams.length > 0 && sel("Team", [["", "No team"], ...teams.map((t) => [t.id, t.name])], c.team_id ?? "", (v) => post("team", { teamId: v ? Number(v) : null })),
    sel("Priority", [["low", "Low"], ["normal", "Normal"], ["high", "High"], ["urgent", "Urgent"]], c.priority, (v) => post("priority", { priority: v, dueAt: c.due_at })),
    tags.map((t) => el("span", { class: "tag" }, t, el("button", { "aria-label": `Remove tag ${t}`, text: T("\u00d7"), onclick: () => post("tags", { tag: t, add: false }) }))),
    tagBox, el("span", { class: "spacer" }),
    sel("Snooze", [["", c.snoozed_until && new Date(c.snoozed_until) > new Date() ? `Snoozed until ${when(c.snoozed_until)}` : "Snooze"], ["1h", "For one hour"], ["1d", "Until tomorrow"], ["7d", "For a week"], ["wake", "Wake now"]], "", (v) => {
      if (!v) return;
      const ms = { "1h": 3600e3, "1d": 86400e3, "7d": 7 * 86400e3 }[v];
      post("snooze", { until: ms ? new Date(Date.now() + ms).toISOString() : null }).then(() => loadList(true));
    }),
    el("button", { text: T("Summarise"), onclick: () => post("summary", {}) }),
    el("button", { text: T("Merge into"), onclick: async () => {
      const into = Number(await askText(`Merge ticket ${id} into which ticket number? Its messages, notes and tags move there. You can undo it.`));
      if (!into) return;
      const out = await api(`/api/desk/conversations/${id}/merge`, { into });
      if (!out.ok) return say(out.why);
      notice = { ok: true, text: `Ticket ${id} was merged into this one.`, undo: out.mergeId };
      await loadList(true); await openConversation(into, true);
    } }),
    el("button", { text: T("Action"), title: T("Propose something to do in another system"), onclick: async () => {
      const { actions: defs } = await api("/api/desk/actions");
      const pick = await askText(`Which action?\n${defs.map((d, i) => `${i + 1}. ${d.label}`).join("\n")}`); const def = defs[Number(pick) - 1]; if (!def) return;
      const input = {}; for (const f of def.inputs) { const v = await askText(`${f.label}${f.required ? "" : " (leave empty to skip)"}`); if (v === null) return; if (v.trim()) input[f.key] = v; }
      const out = await api(`/api/desk/conversations/${id}/actions`, { action: def.name, input });
      notice = { ok: out.ok, text: out.ok ? "Proposed. Read what it will do, then approve it." : out.why }; await openConversation(id, true);
    } }),
    c.channel === "email" && el("button", { text: T("Fill a form"), onclick: async () => {
      const { forms } = await api("/api/desk/forms"); if (!forms.length) return say("Upload a form on the Setup tab first.");
      const pick = forms.length === 1 ? "1" : await askText(`Which form?\n${forms.map((f, i) => `${i + 1}. ${f.name}`).join("\n")}`); const form = forms[Number(pick) - 1]; if (!form) return;
      const typed = {}; for (const b of form.blanks) if (form.links[b.name] === "ask") { const v = await askText(`${b.name}${b.kind === "tick" ? " (yes or no)" : b.options ? ` (${b.options.join(" / ")})` : ""}`); if (v === null) return; typed[b.name] = v; }
      const out = await api(`/api/desk/forms/${form.id}/attach`, { conversationId: id, typed });
      notice = out.ok ? { ok: true, text: `The form is attached to a new draft. Filled: ${out.filled.map((f) => `${f.blank} (from ${f.from})`).join("; ") || "nothing"}.${out.missing.length ? ` Left blank: ${out.missing.map((m) => `${m.blank} (${m.why})`).join("; ")}.` : ""} Nothing is sent until you press Send.` } : { ok: false, text: out.why };
      await openConversation(id, true); await loadList(true);
    } }),
    el("button", { text: T("Write an article from this"), title: T("Turn the team's last reply into a draft article"), onclick: async () => {
      const out = await api(`/api/desk/conversations/${id}/article`, {});
      notice = { ok: out.ok, text: out.ok ? "A draft article was made. Read it on the Knowledge tab and make it live." : out.why }; await openConversation(id, true);
    } }),
    el("button", { class: c.junk ? "" : "danger", text: c.junk ? "Not junk" : "Junk", onclick: async () => { await post("junk", { junk: !c.junk }); await loadList(true); } }),
    el("button", { id: "add-note", text: T("Add internal note"), onclick: () => { noteMode = true; draw(); } }));
  $("#thread").replaceChildren(...[
    el("div", { class: "thread-head" }, el("button", { class: "back", "aria-label": T("Back to the list"), text: T("Back"), onclick: () => { document.body.classList.remove("show-thread"); const on = document.querySelector("#list li.on"); if (on) on.focus(); } }), el("h2", {}, c.customer_id ? el("button", { class: "linkish", title: T("Open the customer page"), text: who, onclick: () => showCustomer(c.customer_id) }) : who), c.verified_identity && el("span", { class: "tag", title: `Your own site vouched for this visitor with a signed token, last at ${when(c.verified_identity.at)}${c.verified_identity.id ? `. Their id on your site: ${c.verified_identity.id}` : ""}`, text: `Signed in as ${c.verified_identity.email}` }), c.language && c.language !== "en" && el("span", { class: "tag", title: "A guess from the customer's own words. Articles and the stand-in model answer in the language the articles are written in.", text: `Wrote in ${({ es: "Spanish", fr: "French", de: "German" })[c.language] || c.language}` }), c.channel === "web" && !c.verified_identity && c.visitor_email && el("span", { class: "muted small", title: T("Anyone can type any email into a chat. Check before sharing anything private."), text: T("email typed by the visitor, not checked") }), el("span", { class: "tag", text: CHANNEL[c.channel] }),
      c.subject && el("span", { class: "muted", text: c.subject }), el("span", { class: "spacer" }),
      c.channel === "web" && el("button", { text: c.taken_over_by ? "Hand back to the AI" : "Take over from the AI", onclick: async () => { await api(`/api/desk/conversations/${id}/takeover`, { take: !c.taken_over_by }); await openConversation(id); await loadList(true); } }),
      el("span", { class: "muted small", text: `Ticket ${c.id}` })),
    bar, el("div", { id: "presence", class: "presence", hidden: true }),
    c.handoff && c.needs_person && el("div", { class: "summary" }, el("b", { text: `Handed to a person · ${when(c.handoff.at)}` }),
      el("div", { text: c.handoff.why }), el("div", { text: c.handoff.summary }),
      el("div", { class: "muted small", text: `Asked: ${c.handoff.facts.question} · Reach them by: ${c.handoff.facts.canBeReachedBy}${c.handoff.facts.articlesLookedAt.length ? ` · Articles looked at: ${c.handoff.facts.articlesLookedAt.join(", ")}` : ""}` })),
    actions.length > 0 && el("div", { class: "summary" }, el("b", { text: T("Actions on this ticket. Nothing runs until you approve it, and it runs once.") }),
      actions.map((a) => el("div", { class: "row" },
        el("span", { text: `${a.status === "proposed" ? (a.proposed_by === "model" ? "Suggested: " : "Proposed: ") : ""}${a.status === "proposed" ? a.preview : a.said || a.preview}` }),
        a.status === "proposed" && el("button", { class: "primary", text: T("Approve and run"), onclick: async () => { const out = await api(`/api/desk/actions/${a.id}/approve`, {}); notice = { ok: out.ok, text: out.said || out.why }; await openConversation(id, true); } }),
        a.status === "proposed" && el("button", { text: T("Cancel"), onclick: async () => { await api(`/api/desk/actions/${a.id}/cancel`, {}); await again(); } }),
        a.status !== "proposed" && el("span", { class: `tag ${a.status === "done" ? "ok" : a.status === "failed" ? "warn" : ""}`, text: a.status })))),
    c.suggestion && el("div", { class: "summary" }, el("b", { text: `Suggested by ${c.suggestion.by === "model" ? "the AI" : "the desk"}. Nothing is applied until you accept.` }),
      el("div", { class: "row" }, el("span", { text: [c.suggestion.tag && `tag ${c.suggestion.tag}`, c.suggestion.priority && `priority ${c.suggestion.priority}`, c.suggestion.teamName && `team ${c.suggestion.teamName}`].filter(Boolean).join(" · ") }),
        el("button", { text: T("Accept"), onclick: () => post("suggestion", {}) }), el("button", { text: T("Dismiss"), onclick: () => post("suggestion", { dismiss: true }) }))),
    (targets && (targets.firstReply || targets.resolve) || ruleLog.length > 0 || c.csat) && el("div", { class: "ticket-bar muted" },
      targets && targets.firstReply && el("span", { text: `First reply: ${TARGET[targets.firstReply.state]}${targets.firstReply.dueAt && targets.firstReply.state !== "met" ? `, due ${when(targets.firstReply.dueAt)}` : ""}` }),
      targets && targets.resolve && el("span", { text: `Resolve: ${TARGET[targets.resolve.state]}${targets.resolve.dueAt && targets.resolve.state !== "met" ? `, due ${when(targets.resolve.dueAt)}` : ""}` }),
      c.csat && el("span", { text: `Customer rated this ${c.csat} of 5` }),
      ruleLog.length > 0 && el("details", {}, el("summary", { text: T("Why it landed here") }), el("ul", {}, ruleLog.map((l) => el("li", { text: `${l.rule_name}: because ${l.because}, it ${l.did}.` }))))),
    c.summary && el("div", { class: "summary" }, el("b", { text: `Summary written by the AI · ${when(c.summary_at)} · for the team, never sent` }), c.summary),
    msgs, composer].filter(Boolean));
  openStatus = c.status;
  clearInterval(presenceTimer);
  const beat = async () => {
    if (openId !== id || $("#tab-conversations").hidden) return;
    const { others } = await api(`/api/desk/conversations/${id}/viewing`, {}, true).catch(() => ({ others: [] }));
    const p = $("#presence"); if (!p) return;
    p.hidden = !others.length;
    p.textContent = others.length ? `${others.map((o) => o.name).join(" and ")} ${others.length === 1 ? "is" : "are"} also looking at this ticket.` : "";
  };
  beat(); presenceTimer = setInterval(beat, 8000);
  msgs.scrollTop = msgs.scrollHeight;
  await loadList(true).catch(() => {});
}

async function loadArticles() {
  const { articles } = await api("/api/desk/articles");
  $("#articles").replaceChildren(...articles.map((a) => {
    const history = el("div", {});
    return el("div", { class: "article" },
      el("h3", {}, el("span", { text: a.title }), el("span", { class: `tag ${a.state === "live" ? "ok" : ""}`, text: a.state === "live" ? "Live" : "Draft: the answerer cannot use it yet" }),
        el("span", { class: "tag", text: `Version ${a.version}` }),
        el("button", { text: T("Edit"), onclick: () => { $("#article-id").value = a.id; $("#article-title").value = a.title; $("#article-body").value = a.body; $("#article-live").checked = a.state === "live"; $("#article-form-title").textContent = "Edit article"; $("#article-title").focus(); } }),
        el("button", { text: T("History"), onclick: async () => {
          const { versions } = await api(`/api/desk/articles/${a.id}/versions`);
          history.replaceChildren(el("table", {}, el("tbody", {}, versions.map((v) => el("tr", {}, el("td", { text: `Version ${v.version}` }), el("td", { text: `${v.saved_by} · ${when(v.saved_at)}` }), el("td", { text: v.state }), el("td", { text: v.body.slice(0, 120) }),
            el("td", {}, v.version !== a.version && el("button", { text: T("Restore"), onclick: async () => { await api(`/api/desk/articles/${a.id}/restore`, { version: v.version }); await loadArticles(); } })))))));
        } })),
      a.source && el("div", { class: "muted small", text: `Imported from ${a.source}` }),
      el("div", { text: a.body }), history);
  }));
  await loadLearning();
}
// Try a question: what the chat would say right now, and why. Nothing is filed.
function tryQuestionCard() {
  const q = el("input", { "aria-label": T("A question a customer might ask"), placeholder: "A question a customer might ask", style: "flex:1" }), out = el("div", { role: "status" });
  const go = async () => {
    if (!q.value.trim()) return;
    out.replaceChildren(el("p", { class: "muted", text: "Asking..." }));
    const r = await api("/api/desk/try-question", { question: q.value }).catch((e) => ({ why: e.message, search: { passages: [], words: [] } }));
    out.replaceChildren(...[
      el("div", { class: r.would_answer ? "notice ok" : "notice", text: r.would_answer ? `The chat would answer: ${r.answer}` : "The chat would say it does not know, and a person would reply." }),
      el("p", { text: r.why }),
      r.search.passages.length > 0 && el("details", {}, el("summary", { text: "What the search found" }),
        el("p", { class: "muted small", text: `Words searched by: ${r.search.words.join(", ")}${r.search.left_out && r.search.left_out.length ? `. Left out as carrying no subject: ${r.search.left_out.join(", ")}` : ""}. A passage needs a score of 0.5.` }),
        el("table", {}, el("tbody", {}, r.search.passages.map((p) => el("tr", {}, el("td", { text: p.title }), el("td", { text: `${p.score}${p.enough ? "" : " (not enough)"}` }), el("td", { text: p.missing.length ? `nothing for: ${p.missing.join(", ")}` : "every word found" }), el("td", { class: "muted small", text: p.passage.slice(0, 140) })))))),
    ].filter(Boolean));
  };
  q.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
  return el("div", { class: "card wide" }, el("p", { class: "muted", text: "See what the website chat would say to a question, and why. Nothing is filed and nobody is written to." }), el("div", { class: "row" }, q, el("button", { class: "primary", text: T("Try it"), onclick: go })), out);
}

// The account's own word list: other ways its customers say what its articles say.
async function loadWordList() {
  const { groups } = await api("/api/desk/word-list");
  const box = el("textarea", { rows: "5", "aria-label": T("Your own words"), placeholder: "One line for each set of words that mean the same to you, with commas.\nrefund, money back\nitem, helmet, lock, light" });
  box.value = groups.map((g) => g.join(", ")).join("\n");
  const said = el("span", { class: "muted", role: "status" });
  $("#try-question").replaceChildren(tryQuestionCard());
  $("#word-list").replaceChildren(el("div", { class: "card wide" },
    el("p", { class: "muted", text: "Search is by words. If your article says \"item\" and a customer asks about a \"helmet\", it will not be found unless you say here that, to you, they mean the same. One line for each set, with commas. It changes what is found, never what is said: answers still come only from your articles." }),
    box, el("div", { class: "row" }, el("button", { class: "primary", text: T("Save"), onclick: async () => {
      const out = await api("/api/desk/word-list", { groups: box.value.split("\n").map((l) => l.split(",").map((w) => w.trim()).filter(Boolean)).filter((g) => g.length) }).catch((e) => ({ ok: false, why: e.message }));
      said.textContent = out.ok ? `Saved ${out.groups.length} line${out.groups.length === 1 ? "" : "s"}.` : out.why;
    } }), said)));
}

async function loadLearning() {
  const [{ gaps }, { reviews }] = await Promise.all([api("/api/desk/gaps"), api("/api/desk/reviews")]);
  $("#gaps").replaceChildren(...(gaps.length ? gaps.map((g) => el("div", { class: "article" },
    el("h3", {}, el("span", { text: g.example }), el("span", { class: "tag warn", text: `Asked ${g.count} time${g.count === 1 ? "" : "s"}` })),
    g.questions.length > 1 && el("div", { class: "muted small", text: `Also: ${g.questions.slice(1, 4).join(" · ")}` }),
    el("div", { class: "row", style: "margin-top:6px" }, el("button", { text: T("Write the article"), onclick: () => { clearArticle(); $("#article-title").value = g.example; $("#article-live").checked = true; $("#article-body").focus(); } }),
      g.conversationIds.slice(0, 3).map((cid) => el("button", { text: `Open ticket ${cid}`, onclick: () => goConversation(cid) }))))) : [el("p", { class: "muted", text: T("No open gaps. Every question so far was covered by an article or closed.") })]));
  $("#reviews").replaceChildren(...(reviews.length ? reviews.map((r) => el("div", { class: "article" },
    el("div", { class: "muted small", text: `Marked wrong by ${r.created_by} · ${when(r.created_at)}${r.article_title ? ` · from the article: ${r.article_title}` : ""}` }),
    el("div", {}, el("strong", { text: T("Asked: ") }), r.question), el("div", {}, el("strong", { text: T("Answered: ") }), r.answer), r.reason && el("div", {}, el("strong", { text: T("Why wrong: ") }), r.reason),
    el("div", { class: "row", style: "margin-top:6px" }, el("button", { text: T("Done"), onclick: async () => { await api(`/api/desk/reviews/${r.id}/done`, {}); await loadLearning(); } }), el("button", { text: `Open ticket ${r.conversation_id}`, onclick: () => goConversation(r.conversation_id) })))) : [el("p", { class: "muted", text: T("No answers are waiting for review.") })]));
}
async function importArticle(body) {
  const out = await fetch("/api/desk/articles/import", { method: "POST", headers: { "content-type": "application/json", "x-inbox": "1" }, body: JSON.stringify(body) }).then((r) => r.json());
  $("#import-said").textContent = out.ok ? `Imported "${out.title}" as a draft. Read it, then make it live.` : out.why || "That could not be imported.";
  if (out.ok) await loadArticles();
}
$("#import-file").addEventListener("change", async (e) => {
  const f = e.target.files[0]; if (!f) return;
  const bytes = new Uint8Array(await f.arrayBuffer()); let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  await importArticle({ name: f.name, contentBase64: btoa(bin) }); e.target.value = "";
});
$("#import-url-form").addEventListener("submit", async (e) => { e.preventDefault(); await importArticle({ url: $("#import-url").value }); });
const clearArticle = () => { $("#article-id").value = ""; $("#article-title").value = ""; $("#article-body").value = ""; $("#article-live").checked = true; $("#article-form-title").textContent = "New article"; };
$("#article-clear").addEventListener("click", clearArticle);
$("#article-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  try { await api("/api/desk/articles", { id: Number($("#article-id").value) || undefined, title: $("#article-title").value, body: $("#article-body").value, state: $("#article-live").checked ? "live" : "draft" }); clearArticle(); await loadArticles(); }
  catch (err) { say(err.message); }
});

async function loadCustomers() {
  const { customers } = await api("/api/desk/customers");
  const { optOuts } = await api("/api/desk/opt-outs");
  $("#opt-outs").replaceChildren(...(optOuts.length ? optOuts.map((o) => el("div", { class: "row" }, el("span", { text: `${o.name || o.email || o.phone}: ${[o.opt_out_email && `no email (${o.email})`, o.opt_out_text && `no texts (${o.phone})`].filter(Boolean).join(", ")}` }))) : [el("p", { class: "muted", text: T("Nobody has asked not to be contacted.") })]));
  $("#customers tbody").replaceChildren(...customers.map((c) => el("tr", { tabindex: "0", onclick: () => showCustomer(c.id), onkeydown: (e) => { if (e.key === "Enter") showCustomer(c.id); } },
    el("td", { text: c.name || "" }), el("td", { text: c.email || "" }), el("td", { text: c.phone || "" }), el("td", { text: c.conversations }),
    el("td", { text: [c.opt_out_email && "email", c.opt_out_text && "text"].filter(Boolean).join(", ") }))));
}
async function showCustomer(id) {
  for (const t of document.querySelectorAll(".tab")) t.classList.toggle("on", t.dataset.tab === "customers");
  for (const m of document.querySelectorAll("main")) m.hidden = m.id !== "tab-customers";
  await loadCustomers();
  const p = await api(`/api/desk/customers/${id}`);
  const c = p.customer;
  const consents = [];
  for (const addr of [c.phone, c.email, ...p.also.flatMap((x) => [x.phone, x.email])].filter(Boolean)) consents.push(...(await api(`/api/desk/consents?address=${encodeURIComponent(addr)}`)).consents);
  $("#customer-page").replaceChildren(el("div", { class: "article" },
    el("h3", {}, el("span", { text: c.name || c.email || c.phone || "A customer" }), el("span", { class: "tag", text: `Customer ${c.id}` })),
    el("div", { class: "muted", text: [c.email, c.phone, ...p.also.flatMap((a) => [a.email, a.phone])].filter(Boolean).join(" · ") }),
    (p.optOuts.email.length > 0 || p.optOuts.text.length > 0) && el("div", { class: "notice", text: `Asked not to be contacted: ${[...p.optOuts.email, ...p.optOuts.text].join(", ")}` }),
    el("table", {}, el("tbody", {}, p.conversations.map((v) => el("tr", { style: "cursor:pointer", tabindex: "0", onclick: () => goConversation(v.id), onkeydown: (e) => { if (e.key === "Enter") goConversation(v.id); } },
      el("td", { text: `Ticket ${v.id}` }), el("td", { text: CHANNEL[v.channel] }), el("td", { text: STATUS[v.status] || v.status }), el("td", { text: `${v.messages} messages` }), el("td", { text: v.last.slice(0, 80) }), el("td", { text: when(v.at) }))))),
    consents.length > 0 && el("div", { class: "muted small", style: "margin-top:8px" }, "Agreed to be contacted: ", consents.map((k) => el("div", { text: `${CHANNEL[k.channel]} ${k.address}: ${k.how}${k.words ? ` ("${k.words.slice(0, 60)}")` : ""}, ${when(k.given_at)}${k.revoked_at ? `. Ended ${when(k.revoked_at)}: ${k.revoked_how}` : ""}` }))),
    el("div", { class: "row", style: "margin-top:10px" },
      (c.phone || c.email) && el("button", { class: "danger", text: T("Mark as opted out"), onclick: async () => {
        const channel = c.phone && c.email ? await askChoice("Which do they want no more of?", [["text", "Texts"], ["email", "Emails"]]) : c.phone ? "text" : "email";
        if (!channel) return;
        const note = await askText(`How do you know they want no more ${channel === "text" ? "texts" : "emails"}? (for example: asked on the phone on Tuesday)`);
        if (!note) return;
        const out = await api(`/api/desk/customers/${id}/opt-out`, { channel, note }); if (!out.ok) say(out.why); await showCustomer(id);
      } }),
      el("button", { text: T("Merge another customer into this one"), onclick: async () => {
        const from = Number(await askText("Customer number to merge into this one (their conversations move here; you can undo it):"));
        if (!from) return;
        const out = await api(`/api/desk/customers/${from}/merge`, { into: id });
        if (!out.ok) return say(out.why);
        lastMerge = out.mergeId; await showCustomer(id);
      } }),
      el("a", { href: `/api/desk/customers/${id}/export`, download: `customer-${id}.json`, text: T("Download everything held about this person") }),
      el("button", { class: "danger", text: T("Delete this person"), onclick: async () => {
        const word = await askText("This hides every conversation, message, note, file and record about this person at once, and deletes them for good after the hold (30 days unless changed). It can be undone only during the hold.\n\nIf they had asked not to be contacted, a one-way mark of that is kept so the request still holds.\n\nType delete to go ahead:");
        if (word !== "delete") return;
        try {
          const out = await api(`/api/desk/customers/${id}/erase`, { confirm: "delete" });
          if (!out.ok) return say(out.why);
          await loadCustomers();
          const d = out.receipt.deleted;
          $("#customer-page").replaceChildren(el("div", { class: "notice ok" }, el("strong", { text: T("Deleted. ") }), `Receipt: ${d.conversations || 0} conversations, ${d.messages || 0} messages, ${d.notes || 0} notes, ${d.attachments || 0} files, ${d.consents || 0} agreement records, at ${when(out.receipt.deletedAt)} by ${out.receipt.deletedBy}. Hidden now, deleted for good on ${when(out.receipt.purgeAfter)}; an admin can undo it until then. Kept: ${out.receipt.kept}`));
        } catch (e) { say(e.message); }
      } }),
      lastMerge && el("button", { text: T("Undo the last merge"), onclick: async () => { const out = await api(`/api/desk/merges/${lastMerge}/undo`, {}); if (!out.ok) say(out.why); lastMerge = null; await showCustomer(id); } }))));
}
async function goConversation(id) {
  for (const t of document.querySelectorAll(".tab")) t.classList.toggle("on", t.dataset.tab === "conversations");
  for (const m of document.querySelectorAll("main")) m.hidden = m.id !== "tab-conversations";
  await loadList(true); await openConversation(id);
}

// Keyboard: the whole queue can be worked with no mouse. Keys do nothing while you are typing in a box.
let gPressed = 0;
$("#keys-help").addEventListener("click", () => $("#keys").showModal());
{ const sw = $("#single-keys"); sw.checked = singleKeysOn(); sw.addEventListener("change", () => setSingleKeys(sw.checked)); }
document.addEventListener("keydown", async (e) => {
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
  if (e.key === "Escape" && typing) { e.target.blur(); return; }
  if (typing || e.ctrlKey || e.metaKey || e.altKey || $("#desk").hidden || $("#keys").open || $("#ask").open) return;
  // With single-key shortcuts switched off, only "?" still works, so the list (and the switch) can always be reached.
  if (!singleKeysOn() && e.key !== "?") return;
  const tab = (name) => document.querySelector(`.tab[data-tab="${name}"]`).click();
  if (Date.now() - gPressed < 1500) {
    gPressed = 0;
    const to = { c: "conversations", u: "customers", k: "knowledge", s: "sent", a: "audit", r: "reports" }[e.key];
    if (to) { e.preventDefault(); tab(to); }
    return;
  }
  const onList = !$("#tab-conversations").hidden;
  const key = e.key === "/" && e.shiftKey ? "?" : e.key;
  const act = { "?": () => $("#keys").showModal(), g: () => { gPressed = Date.now(); }, "/": () => { if (!onList) tab("conversations"); $("#f-q").focus(); } }[key];
  if (act) { e.preventDefault(); act(); return; }
  if (!onList) return;
  if (e.key === "j" || e.key === "k") {
    e.preventDefault();
    const i = listIds.indexOf(openId), next = listIds[Math.max(0, Math.min(listIds.length - 1, (i < 0 ? 0 : i + (e.key === "j" ? 1 : -1))))];
    if (next != null && next !== openId) { await openConversation(next); document.querySelector("#list li.on")?.scrollIntoView({ block: "nearest" }); }
    return;
  }
  if (openId == null) return;
  const id = openId;
  const call = async (path, body) => { const out = await api(`/api/desk/conversations/${id}/${path}`, body); if (out.ok === false) say(out.why); await openConversation(id); await loadList(true); };
  const onTicket = {
    r: () => $("#reply")?.focus(),
    e: () => call("status", { status: openStatus === "solved" ? "open" : "solved" }),
    a: async () => call("assign", { userId: (await api("/api/desk/team")).me }),
    n: () => $("#add-note")?.click(),
    t: () => $("#add-tag")?.focus(),
  }[e.key];
  if (onTicket) { e.preventDefault(); await onTicket(); }
});

const day = (d) => d.toISOString().slice(0, 10);
async function loadReports() {
  if (!$("#r-to").value) { $("#r-to").value = day(new Date(Date.now() + 86400000)); $("#r-from").value = day(new Date(Date.now() - 90 * 86400000)); }
  const q = `from=${$("#r-from").value}&to=${$("#r-to").value}&comeBackDays=${$("#r-days").value || 7}`;
  $("#r-export").href = `/api/desk/export/events.csv?from=${$("#r-from").value}&to=${$("#r-to").value}`;
  const r = await api(`/api/desk/reports?${q}`), x = r.resolution;
  const tile = (value, text) => el("div", { class: "tile" }, el("b", { text: value }), el("span", { text }));
  $("#report-tiles").replaceChildren(
    tile(x.tickets, "tickets in this period"), tile(x.confirmed, "the customer confirmed it was solved"), tile(x.wentQuiet, "went quiet after our answer (not the same as happy)"),
    tile(x.cameBack, `came back within ${x.comeBackDays} days of being solved`), tile(x.open, "still open"), tile(x.aiOnlyWentQuiet, "answered by the AI alone, then silence"),
    tile(`${r.repeat.within30Days} of ${r.repeat.customers}`, "customers contacted us twice within 30 days"),
    tile(r.cost.total.cost != null ? r.cost.total.cost : `${r.cost.total.inputTokens + r.cost.total.outputTokens}`, r.cost.total.cost != null ? `model cost, at your own prices (${r.cost.total.calls} calls)` : `model tokens used (${r.cost.total.calls} calls). Set your prices to see cost`));
  // The chart markup is built by chart.js, which escapes every word and refuses a chart with no label.
  const charts = $("#report-charts"); charts.replaceChildren();
  for (const c of r.charts) { const box = el("div", {}); try { box.innerHTML = renderChart(c, r.labels); } catch (e) { box.append(el("p", { class: "notice", text: e.message })); } charts.append(box); }
  const table = (title, head, rows) => el("div", {}, el("strong", { text: title }), el("table", {}, el("thead", {}, el("tr", {}, head.map((h) => el("th", { text: h })))), el("tbody", {}, rows.map((row) => el("tr", {}, row.map((v) => el("td", { text: v == null ? "" : v })))))));
  const times = (rows) => rows.map((w) => [w.group, w.tickets, w.replied, w.medianFirstReplyMinutes, w.p90FirstReplyMinutes, w.solved, w.medianResolveMinutes, w.p90ResolveMinutes]);
  const head = ["", "Tickets", "Replied", "First reply, middle (min)", "First reply, nine in ten (min)", "Solved", "To solve, middle (min)", "To solve, nine in ten (min)"];
  $("#report-tables").replaceChildren(table("By week", head, times(r.tables.byWeek)), table("By channel", head, times(r.tables.byChannel)), table("By team", head, times(r.tables.byTeam)),
    table("Model use by month", ["Month", "Calls", "Tokens in", "Tokens out", "Cost"], r.cost.byMonth.map((m) => [m.month, m.calls, m.inputTokens, m.outputTokens, m.cost == null ? "prices not set" : m.cost])));
  const rv = await api("/api/desk/review-samples");
  $("#report-review").replaceChildren(
    el("div", { class: "row" }, el("button", { text: T("Pick 10 answers to review"), onclick: async () => { const out = await api("/api/desk/review-samples", { count: 10 }); if (!out.added) say("There are no AI answers left that nobody has reviewed."); await loadReports(); } }),
      el("span", { class: "muted", text: rv.scores.length ? rv.scores.map((s) => `Week of ${s.week}: ${s.right} of ${s.reviewed} right`).join(" · ") : "Nothing reviewed yet." })),
    rv.samples.map((s) => el("div", { class: "article" }, el("div", {}, el("strong", { text: T("Asked: ") }), s.question), el("div", {}, el("strong", { text: T("The AI answered: ") }), s.answer),
      s.article_title && el("div", { class: "muted small", text: `From the article: ${s.article_title}` }),
      el("div", { class: "row", style: "margin-top:6px" }, el("button", { text: T("Right"), onclick: async () => { await api(`/api/desk/review-samples/${s.id}`, { verdict: "right" }); await loadReports(); } }),
        el("button", { class: "danger", text: T("Wrong"), onclick: async () => { const note = await askText("What was wrong with it?"); if (note === null) return; await api(`/api/desk/review-samples/${s.id}`, { verdict: "wrong", note }); await loadReports(); } })))));
}
/** How many people, and when: one row per day, one column per hour that has any messages or is open. */
async function loadStaffing() {
  const v = (id) => encodeURIComponent($(id).value);
  const r = await api(`/api/desk/reports/staffing?handle=${v("#s-handle")}&within=${v("#s-within")}&share=${v("#s-share")}&weeks=${v("#s-weeks")}&shrink=${v("#s-shrink")}`);
  const out = $("#staff-out");
  if (!r.ok) return out.replaceChildren(el("p", { class: "notice", text: r.why }));
  const days = { mon: "Monday", tue: "Tuesday", wed: "Wednesday", thu: "Thursday", fri: "Friday", sat: "Saturday", sun: "Sunday" };
  const hours = [...new Set(r.slots.filter((s) => s.open || s.expected > 0).map((s) => s.hour))].sort((a, b) => a - b);
  const cell = (s) => s.open ? `${s.people ?? "too many"}${s.waiting > 0 ? "*" : ""}${s.peopleBusiest !== s.people ? ` (${s.peopleBusiest ?? "too many"})` : ""}` : s.expected > 0 ? "closed" : "";
  const c = r.check;
  out.replaceChildren(
    el("p", { text: `About ${r.week.expected} messages a week, from ${r.weeksUsed} full weeks, in ${r.timezone}. People needed per hour, open hours only: ${r.week.personHours} person-hours a week.` }),
    el("p", { class: "muted", text: c ? `Checked on the last full week: this method, using the ${c.weeksUsed} weeks before it, expected ${c.forecastTotal} messages and ${c.actualTotal} came${c.miss == null ? "." : `, missing by ${Math.round(c.miss * 100)} per cent of what came, hour by hour.`}` : "" }),
    el("table", {}, el("caption", { class: "muted", text: "People needed in each hour; in brackets, for the busiest of those weeks." }),
      el("thead", {}, el("tr", {}, el("th", { text: "" }), hours.map((h) => el("th", { text: `${String(h).padStart(2, "0")}:00` })))),
      el("tbody", {}, Object.keys(days).map((d) => el("tr", {}, el("th", { text: days[d] }), hours.map((h) => el("td", { text: cell(r.slots.find((s) => s.day === d && s.hour === h)) })))))),
    el("ul", { class: "muted small" }, r.slots.some((s) => s.waiting > 0) ? el("li", { text: "* includes messages that came while you were closed." }) : null, r.notes.map((n) => el("li", { text: n }))));
}
$("#staff-form").addEventListener("submit", (e) => { e.preventDefault(); loadStaffing().catch((err) => $("#staff-out").replaceChildren(el("p", { class: "notice", text: err.message }))); });
$("#report-period").addEventListener("submit", (e) => { e.preventDefault(); loadReports().catch((err) => say(err.message)); });

async function loadSent() {
  const { outbox } = await api("/api/desk/outbox");
  $("#sent-note").textContent = me.sending === "live" ? "Messages handed to your carriers." : "Sending is in catcher mode: approved messages are kept here and nothing leaves this machine.";
  $("#outbox").replaceChildren(...(outbox.length ? outbox.map((o) => el("div", { class: "sent" },
    el("div", { class: "muted small", text: `${CHANNEL[o.channel] || o.channel} to ${o.recipient} · ${when(o.created_at)} · ${o.carrier}` }),
    o.subject && el("strong", { text: `${o.subject}\n` }), o.body)) : [el("p", { class: "muted", text: T("Nothing has been sent yet.") })]));
}

async function loadAudit() {
  const { audit } = await api("/api/desk/audit");
  $("#audit tbody").replaceChildren(...audit.map((a) => el("tr", {}, el("td", { text: when(a.at) }), el("td", { text: a.actor }), el("td", { text: a.action.replaceAll("_", " ") }),
    el("td", { text: a.conversation_id ?? "" }), el("td", {}, el("code", { text: Object.keys(a.detail || {}).length ? JSON.stringify(a.detail) : "" })))));
}

$("#audit-check").addEventListener("click", async () => {
  const said = $("#audit-said"); said.textContent = "Checking...";
  try {
    const v = await api("/api/desk/audit/verify");
    said.className = v.ok ? "notice ok" : "notice";
    said.textContent = v.ok ? `All ${v.rows} rows follow one another and none was changed.${v.erased ? ` ${v.erased} were blanked by a deletion that is on record.` : ""} The trail ends in ${String(v.head).slice(0, 12)}. Keep that value somewhere else to notice a trail that was cut short.`
      : `Row ${v.firstBadId} does not check out: ${v.why}.`;
  } catch (e) { said.className = "notice"; said.textContent = e.message; }
});

// People, roles, two-step sign-in, single sign-on, session rules, how long conversations are kept.
async function loadSecurity() {
  const box = $("#security"), parts = [];
  const tryGet = async (path) => { try { return await api(path); } catch { return null; } };
  const saidLine = () => el("span", { class: "muted", role: "status" });
  const tell = (said, out, ok = "Saved.") => { said.textContent = out.ok ? ok : out.why || "Not saved."; };

  // Two-step sign-in: everyone sets up their own.
  const twoSaid = saidLine(), twoBox = el("div", {});
  const mine = el("div", { class: "card wide" }, el("h3", { text: T("Your sign-in") }), el("p", { class: "muted", text: `You are signed in as ${me.email} (${me.roleLabel}).` }),
    el("div", { class: "row" },
      el("button", { text: T("Set up two-step sign-in"), onclick: async () => {
        const out = await api("/api/desk/two-step/start", {});
        if (!out.ok) return tell(twoSaid, out);
        const code = el("input", { "aria-label": T("Six-digit code"), inputmode: "numeric", maxlength: "6", size: "8", placeholder: T("123456") });
        twoBox.replaceChildren(el("p", { text: T("Add this key to an authenticator app, then type the code it shows. The key is shown once.") }), el("code", { text: out.secret }),
          el("div", { class: "row", style: "margin-top:8px" }, code, el("button", { class: "primary", text: T("Turn it on"), onclick: async () => {
            const done = await api("/api/desk/two-step/confirm", { code: code.value.trim() });
            if (!done.ok) return tell(twoSaid, done);
            twoBox.replaceChildren(el("div", { class: "notice ok", text: T("Two-step sign-in is on. Keep these recovery codes somewhere safe. Each works once, and they are not shown again.") }), el("div", { class: "codes" }, done.recoveryCodes.map((c) => el("div", { text: c }))));
            twoSaid.textContent = "";
          } })));
      } }),
      el("button", { text: T("Turn two-step sign-in off"), onclick: async () => { const code = await askText("Type a code from your authenticator app to turn it off:"); if (!code) return; tell(twoSaid, await api("/api/desk/two-step/disable", { code: code.trim() }), "Two-step sign-in is off."); } }),
      el("button", { text: T("Change my password"), onclick: () => {
        const cur = el("input", { type: "password", "aria-label": T("Current password"), placeholder: T("Current password"), autocomplete: "current-password" }), next = el("input", { type: "password", "aria-label": T("New password"), placeholder: T("New password"), autocomplete: "new-password" });
        twoBox.replaceChildren(el("div", { class: "row", style: "margin-top:8px" }, cur, next, el("button", { class: "primary", text: T("Change it"), onclick: async () => {
          const out = await api("/api/desk/my-password", { current: cur.value, next: next.value });
          if (!out.ok) return tell(twoSaid, out);
          say("Your password is changed. Sign in again with the new one."); showSignIn();
        } })));
      } }),
      el("button", { text: T("Sign me out everywhere"), onclick: async () => { if (!await askYes("This ends every session of yours, this one included.")) return; await api("/api/desk/sign-out-everywhere", {}); showSignIn(); } }), twoSaid), twoBox);
  parts.push(mine);

  const people = await tryGet("/api/desk/people");
  if (people) {
    const said = saidLine();
    const roleSelect = (value) => el("select", { "aria-label": T("Role") }, people.roles.map((r) => el("option", { value: r.role, text: r.label, selected: r.role === value })));
    const rows = people.people.map((p) => {
      const role = roleSelect(p.role);
      role.addEventListener("change", async () => { tell(said, await api(`/api/desk/people/${p.id}`, { role: role.value }), `${p.name} is now: ${role.selectedOptions[0].textContent}.`); if (said.textContent.includes("needs")) role.value = p.role; });
      return el("tr", {}, el("td", { text: p.name }), el("td", { text: p.email }), el("td", {}, role), el("td", { text: p.two_step ? "On" : "Off" }), el("td", { text: p.active ? (p.last_seen ? when(p.last_seen) : "Never signed in") : "Switched off" }),
        el("td", {}, el("div", { class: "row" },
          el("button", { text: p.active ? "Switch off" : "Switch on", onclick: async () => { const out = await api(`/api/desk/people/${p.id}`, { active: !p.active }); if (!out.ok) return tell(said, out); await loadSecurity(); } }),
          el("button", { text: T("Sign out"), onclick: async () => { const out = await api(`/api/desk/people/${p.id}/sign-out`, {}); said.textContent = out.ok ? `${p.name} was signed out of ${out.ended} session${out.ended === 1 ? "" : "s"}.` : "Not done."; } }))));
    });
    const name = el("input", { "aria-label": T("Name"), placeholder: T("Name") }), email = el("input", { "aria-label": T("Email"), type: "email", placeholder: T("Email") }), pass = el("input", { "aria-label": T("First password"), type: "password", placeholder: T("First password"), autocomplete: "new-password" }), role = roleSelect("agent");
    parts.push(el("div", { class: "card wide" }, el("h3", { text: T("People") }),
      el("table", {}, el("thead", {}, el("tr", {}, ["Name", "Email", "Role", "Two-step", "Last seen", ""].map((h) => el("th", { text: h })))), el("tbody", {}, rows)),
      el("div", { class: "row", style: "margin-top:12px" }, name, email, pass, role, el("button", { class: "primary", text: T("Add person"), onclick: async () => { const out = await api("/api/desk/people", { name: name.value, email: email.value, password: pass.value, role: role.value }); if (!out.ok) return tell(said, out); await loadSecurity(); } })), said,
      el("details", { style: "margin-top:10px" }, el("summary", { text: T("What each role may do") }),
        el("table", {}, el("tbody", {}, people.rules.map((r) => el("tr", {}, el("td", { text: r.what }), el("td", { text: `${(people.roles.find((x) => x.role === r.needs) || {}).label || r.needs} and above` })))))),
      el("p", { class: "muted small", text: T("Anything not in this list is refused for everyone.") })));
  }

  const sso = await tryGet("/api/desk/sso");
  if (sso) {
    const said = saidLine(), issuer = el("input", { "aria-label": T("Issuer address"), type: "url", placeholder: T("https://login.your-company.example") }), cid = el("input", { "aria-label": T("Client id") }), secret = el("input", { "aria-label": T("Client secret"), type: "password", autocomplete: "off", placeholder: sso.issuer ? "Saved. Leave empty to keep it." : "" }), req = el("input", { type: "checkbox" });
    issuer.value = sso.issuer || ""; cid.value = sso.clientId || ""; req.checked = !!sso.required;
    parts.push(el("div", { class: "card wide" }, el("h3", { text: T("Single sign-on") }), el("p", { class: "muted", text: T("People sign in through your own sign-in system (OpenID Connect). Give that system this return address:") }), el("code", { text: sso.callback }),
      el("label", {}, "Issuer address", issuer), el("label", {}, "Client id", cid), el("label", {}, "Client secret (stored encrypted, never shown again)", secret),
      el("label", { class: "row" }, req, "Everyone but owners must sign in this way"),
      el("div", { class: "row" }, el("button", { class: "primary", text: T("Save single sign-on"), onclick: async () => { tell(said, await api("/api/desk/sso", { issuer: issuer.value, clientId: cid.value, clientSecret: secret.value, required: req.checked })); secret.value = ""; } }), said)));
  }

  const rules = await tryGet("/api/desk/session-rules");
  if (rules) {
    const said = saidLine(), idle = el("input", { "aria-label": T("Minutes"), type: "number", min: "5", placeholder: T("No limit") }), nets = el("textarea", { rows: "3", "aria-label": T("Allowed networks"), placeholder: T("One per line, for example 203.0.113.0/24. Empty means anywhere.") });
    idle.value = rules.idleMinutes ?? ""; nets.value = (rules.allowedNetworks || []).join("\n");
    parts.push(el("div", { class: "card wide" }, el("h3", { text: T("Sessions") }), el("label", {}, "Sign people out after this many minutes without use", el("div", {}, idle)), el("label", {}, "Only allow sign-in from these networks", nets),
      el("div", { class: "row" }, el("button", { class: "primary", text: T("Save session rules"), onclick: async () => tell(said, await api("/api/desk/session-rules", { idleMinutes: idle.value, allowedNetworks: nets.value.split("\n").map((x) => x.trim()).filter(Boolean) })) }), said)));
  }

  const apiKeys = await tryGet("/api/desk/api-keys");
  if (apiKeys) {
    const said = saidLine(), shown = el("div", {}), name = el("input", { "aria-label": T("What uses this key"), placeholder: T("What uses this key, for example: shop order form") });
    const boxes = apiKeys.scopes.map((sc) => { const b = el("input", { type: "checkbox", value: sc }); b.checked = sc === "read"; return el("label", { class: "row" }, b, ({ read: "May read", write: "May write anything the API offers, live articles included", draft_only: "May file messages, add notes and leave drafts, and write articles only as drafts (cannot change what customers are told)" })[sc] || sc); });
    const ends = el("input", { type: "number", min: "1", max: "3650", "aria-label": T("Days until the key ends"), placeholder: "Ends after (days). Empty: no end", style: "width:14em" });
    parts.push(el("div", { class: "card wide" }, el("h3", { text: T("API keys") }),
      el("p", { class: "muted" }, "For another program to read this desk or leave drafts in it. A key can never send to a customer: a reply left with a key waits here for a person's yes. ", "The reference is docs/api/README.md in the repository."),
      el("table", {}, el("thead", {}, el("tr", {}, ["Name", "Ends in", "May", "Last used", ""].map((h) => el("th", { text: h })))), el("tbody", {}, apiKeys.keys.length ? apiKeys.keys.map((k) => el("tr", {}, el("td", { text: k.name }), el("td", {}, el("code", { text: k.hint })), el("td", { text: k.scopes.join(", ") }), el("td", { text: k.revoked_at ? `Switched off ${when(k.revoked_at)}` : k.expired ? `Ended ${when(k.expires_at)}` : `${k.last_used_at ? when(k.last_used_at) : "Never"}${k.expires_at ? ` · ends ${when(k.expires_at)}` : ""}` }),
        el("td", {}, el("button", { text: T("What it did"), onclick: async () => {
          const out = await api(`/api/desk/api-keys/${k.id}/activity`);
          shown.replaceChildren(el("h4", { text: `What the key "${k.name}" wrote (newest first)` }), out.activity.length ? el("table", {}, el("tbody", {}, out.activity.map((r) => el("tr", {}, el("td", { text: when(r.at) }), el("td", { text: r.action.replaceAll("_", " ") }), el("td", { text: r.conversationId ? `Ticket ${r.conversationId}` : "" }))))) : el("p", { class: "muted", text: "Nothing yet. Reads are not recorded; writes are." }));
        } }), " ", !k.revoked_at && el("button", { class: "danger", text: T("Switch off"), onclick: async () => { if (!await askYes(`Switch off the key "${k.name}"? Whatever uses it stops working at once.`)) return; const out = await api(`/api/desk/api-keys/${k.id}/revoke`, {}); if (!out.ok) return tell(said, out); await loadSecurity(); } })))) : [el("tr", {}, el("td", { colspan: "5", class: "muted", text: T("No keys yet.") }))])),
      el("div", { class: "row", style: "margin-top:12px" }, name, ends, ...boxes, el("button", { class: "primary", text: T("Make a key"), onclick: async () => {
        const out = await api("/api/desk/api-keys", { name: name.value, scopes: boxes.map((b) => b.querySelector("input")).filter((i) => i.checked).map((i) => i.value), expiresInDays: ends.value });
        if (!out.ok) return tell(said, out);
        shown.replaceChildren(el("div", { class: "notice ok" }, "Copy this key now. It is shown once and cannot be read back: ", el("code", { text: out.key, style: "user-select:all;word-break:break-all" })));
        name.value = ""; said.textContent = "";
      } })), said, shown));
  }

  const ident = await tryGet("/api/desk/chat-identity");
  if (ident) {
    const said = saidLine(), shown = el("div", {});
    parts.push(el("div", { class: "card wide" }, el("h3", { text: T("Signed-in visitors on the chat") }),
      el("p", { class: "muted", text: T("When a visitor is signed in on your own site, your server can vouch for them with a signed token, and the desk shows who they are as checked. Without it, a name or email typed into a chat is only what the visitor says. How to make the token: docs/chat-identity.md in the repository.") }),
      el("p", { text: ident.set ? `A secret was made on ${when(ident.madeAt)}.` : "No secret has been made yet, so every token is refused." }),
      el("div", { class: "row" }, el("button", { class: ident.set ? "danger" : "primary", text: ident.set ? "Replace the secret" : "Make the secret", onclick: async () => {
        if (ident.set && !await askYes("Replacing the secret ends every token made with the old one. Your site must be given the new secret before signed-in visitors are recognised again.")) return;
        const out = await api("/api/desk/chat-identity/secret", {});
        shown.replaceChildren(el("div", { class: "notice ok" }, "Give this secret to your server only. Never put it in a web page. It is shown once: ", el("code", { text: out.secret, style: "user-select:all;word-break:break-all" })));
      } }), said), shown));
  }

  const keep = await tryGet("/api/desk/retention");
  if (keep) {
    const said = saidLine(), days = el("input", { "aria-label": T("Days"), type: "number", min: "1", max: "3650", placeholder: T("Forever") }); days.value = keep.days ?? "";
    parts.push(el("div", { class: "card wide" }, el("h3", { text: T("How long conversations are kept") }),
      el("p", { class: "muted", text: T("A solved or closed conversation is deleted this many days after its last message. An open conversation is never deleted. Leave it empty to keep everything until you delete it yourself. It runs once a day.") }),
      el("div", { class: "row" }, days, el("span", { text: T("days") }), el("button", { class: "primary", text: T("Save"), onclick: async () => tell(said, await api("/api/desk/retention", { days: days.value })) }),
        el("button", { class: "danger", text: T("Save and delete what is past the time now"), onclick: async () => { if (!await askYes("Conversations past the time will be deleted now. This cannot be undone.")) return; const out = await api("/api/desk/retention", { days: days.value, runNow: true }); tell(said, out, out.ran ? `Saved. ${out.ran.deleted} conversation${out.ran.deleted === 1 ? " was" : "s were"} deleted.` : "Saved."); } }), said)));
  }
  box.replaceChildren(...parts);
}

// The first-run guide: what to do with an empty desk, each step ticked from the account's own data.
async function firstRunCard(after) {
  const fr = await api("/api/desk/first-run");
  const said = el("span", { class: "muted", role: "status" });
  const pick = el("select", { "aria-label": T("Example desk") }, fr.examples.map((n) => el("option", { value: n, text: ({ shop: "An online shop", software: "A software company", service: "A service business" })[n] || n })));
  const go = (tab) => document.querySelector(`.tab[data-tab="${({ Knowledge: "knowledge", Setup: "setup", "People and security": "security", Conversations: "conversations" })[tab]}"]`).click();
  return el("div", { class: "card wide" }, el("h3", { text: T("Getting started") }),
    el("p", { class: "muted", text: "Six steps from an empty desk to answering customers. Each is ticked when the desk can see it is done. Nothing here sends anything." }),
    el("ol", {}, fr.steps.map((s) => el("li", { style: "margin:6px 0" }, el("span", { class: s.done ? "tag ok" : "tag", text: s.done ? "Done" : "To do" }), " ", s.text, " ", el("button", { class: "link", text: `Open ${s.where}`, onclick: () => go(s.where) })))),
    fr.mayLoad && el("div", { class: "row" }, el("span", { text: "Try it with made-up data:" }), pick,
      el("button", { class: "primary", text: "Load this example", onclick: async () => {
        said.textContent = "Loading...";
        const out = await api("/api/desk/example", { name: pick.value });
        if (!out.ok) { said.textContent = out.why; return; }
        said.textContent = `Loaded: ${out.articles} articles, ${out.teams} teams, ${out.rules} routing rules, ${out.conversations} made-up conversations. Nothing was sent.`;
        openId = null; await loadList(); if (after) await after();
      } }),
      fr.exampleConversations > 0 && el("button", { class: "danger", text: `Remove the ${fr.exampleConversations} example conversations`, onclick: async () => {
        if (!await askYes("Remove the made-up conversations and their made-up customers? Articles, teams and rules stay. Real conversations are not touched.")) return;
        const out = await api("/api/desk/example/remove", {});
        said.textContent = `Removed ${out.conversations} conversations and ${out.customers} made-up customers.`;
        openId = null; $("#thread").replaceChildren(); await loadList(); if (after) await after();
      } }), said));
}
async function showFirstRun() { $("#thread").replaceChildren(el("div", { class: "pad" }, await firstRunCard(null))); }

async function loadSetup() {
  const origin = location.origin;
  const rules = await api("/api/desk/rules");
  const tone = el("input", { "aria-label": T("Tone"), placeholder: T("For example: warm and brief"), maxlength: "300" }); tone.value = rules.tone || "";
  const never = el("textarea", { rows: "3", "aria-label": T("Never say") }); never.value = rules.neverSay.join("\n");
  const always = el("textarea", { rows: "3", "aria-label": T("Always a person") }); always.value = rules.alwaysPerson.join("\n");
  const mode = el("select", { "aria-label": T("Website chat") }, el("option", { value: "answer", text: T("Answer visitors from live articles"), selected: rules.webChatMode === "answer" }), el("option", { value: "draft", text: T("Every chat answer waits for a person's yes"), selected: rules.webChatMode === "draft" }));
  const said = el("span", { class: "muted", role: "status" });
  const lines = (t) => t.value.split("\n").map((x) => x.trim()).filter(Boolean);
  const rulesForm = el("div", { class: "card wide" }, el("label", {}, "Tone (style only; it adds no facts)", tone), el("label", {}, "Never say (a phrase here stops an answer that uses it)", never),
    el("label", {}, "Always a person (the AI does not answer a message that mentions one of these)", always), el("label", {}, "Website chat", el("div", {}, mode)),
    el("div", { class: "row" }, el("button", { class: "primary", text: T("Save rules"), onclick: async () => { const out = await api("/api/desk/rules", { tone: tone.value, neverSay: lines(never), alwaysPerson: lines(always), webChatMode: mode.value }); said.textContent = out.ok ? "Saved." : "Not saved."; } }), said));
  const ds = await api("/api/desk/settings");
  const DAYS = [["mon", "Monday"], ["tue", "Tuesday"], ["wed", "Wednesday"], ["thu", "Thursday"], ["fri", "Friday"], ["sat", "Saturday"], ["sun", "Sunday"]];
  const tz = el("input", { "aria-label": T("Time zone"), placeholder: T("For example Europe/Lisbon") }); tz.value = ds.timezone;
  const dayRows = DAYS.map(([k, name]) => { const iv = (ds.hours && ds.hours[k] && ds.hours[k][0]) || ["", ""]; const from = el("input", { type: "time", "aria-label": `${name} opens` }), to = el("input", { type: "time", "aria-label": `${name} closes` }); from.value = iv[0]; to.value = iv[1]; return { k, name, from, to }; });
  const hol = el("input", { "aria-label": T("Holidays"), placeholder: T("2027-01-01, 2027-12-25") }); hol.value = ds.holidays.join(", ");
  const num = (label, v) => { const i = el("input", { type: "number", min: "1", "aria-label": label }); i.value = v ?? ""; return i; };
  const fr = num("First reply minutes", ds.firstReplyMinutes), rs = num("Resolve minutes", ds.resolveMinutes), es = num("Escalate after minutes", ds.escalateAfterMinutes);
  const sat = el("input", { type: "checkbox" }); sat.checked = ds.askSatisfaction;
  const undo = num("Undo seconds", ds.undoSeconds || ""); undo.min = "0"; undo.max = "120";
  const dsaid = el("span", { class: "muted", role: "status" });
  const deskForm = el("div", { class: "card wide" }, el("label", {}, "Time zone", tz),
    el("table", {}, el("tbody", {}, dayRows.map((d) => el("tr", {}, el("td", { text: d.name }), el("td", {}, d.from), el("td", {}, d.to))))),
    el("p", { class: "muted small", text: T("A day with no times is closed. With no times at all, every hour counts as open.") }),
    el("label", {}, "Holidays (dates, comma separated)", hol), el("label", {}, "First reply target, in business minutes", fr), el("label", {}, "Resolve target, in business minutes", rs),
    el("label", {}, "Raise the priority of an unanswered ticket after this many business minutes", es),
    el("label", {}, "Seconds to undo a sent email or text (0 sends at once, 120 at most)", undo),
    el("label", { class: "row" }, sat, " When a ticket is solved, prepare a satisfaction question (it is a draft; a person sends it)"),
    el("div", { class: "row" }, el("button", { class: "primary", text: T("Save hours and targets"), onclick: async () => {
      const hours = {}; for (const d of dayRows) if (d.from.value && d.to.value) hours[d.k] = [[d.from.value, d.to.value]];
      const out = await api("/api/desk/settings", { timezone: tz.value, hours, holidays: hol.value.split(",").map((x) => x.trim()).filter(Boolean), firstReplyMinutes: fr.value, resolveMinutes: rs.value, escalateAfterMinutes: es.value, askSatisfaction: sat.checked, undoSeconds: undo.value });
      dsaid.textContent = out.ok ? `Saved. Time zone: ${out.timezone}.` : "Not saved."; tz.value = out.timezone;
    } }), dsaid));
  const allTeams = (await api("/api/desk/teams")).teams, people = (await api("/api/desk/team")).team;
  const tname = el("input", { placeholder: T("Team name"), "aria-label": T("Team name") });
  const tmethod = el("select", { "aria-label": T("How tickets are given out") }, el("option", { value: "none", text: T("Nobody is assigned automatically") }), el("option", { value: "round_robin", text: T("In turn") }), el("option", { value: "least_busy", text: T("To the least busy person") }));
  const tchecks = people.map((u) => { const c = el("input", { type: "checkbox", value: u.id }); return { c, row: el("label", { class: "row" }, c, ` ${u.name}`) }; });
  const METHOD = { none: "nobody assigned automatically", round_robin: "in turn", least_busy: "least busy" };
  const teamsBox = el("div", { class: "card wide" },
    allTeams.map((t) => el("div", { text: `${t.name}: ${t.members.map((id) => people.find((u) => u.id === id)?.name || id).join(", ") || "no members"} (${METHOD[t.assign_method]})` })),
    el("div", { class: "row", style: "margin-top:10px" }, tname, tmethod), tchecks.map((x) => x.row),
    el("button", { text: T("Add team"), onclick: async () => { const out = await api("/api/desk/teams", { name: tname.value, assignMethod: tmethod.value, members: tchecks.filter((x) => x.c.checked).map((x) => Number(x.c.value)) }); if (!out.ok) return say(out.why); await loadSetup(); } }));
  const allRules = (await api("/api/desk/routing-rules")).rules;
  const rname = el("input", { placeholder: T("Rule name"), "aria-label": T("Rule name") }), rwords = el("input", { placeholder: T("Subjects, comma separated (the model reads which a message is about)"), "aria-label": T("Words") });
  const rchannel = el("select", { "aria-label": T("Channel") }, el("option", { value: "", text: T("Any channel") }), el("option", { value: "web", text: T("Website chat") }), el("option", { value: "email", text: T("Email") }), el("option", { value: "text", text: T("Text") }));
  const rdomain = el("input", { placeholder: T("Customer email domain, for example bigco.example"), "aria-label": T("Email domain") });
  const rteam = el("select", { "aria-label": T("Send to team") }, el("option", { value: "", text: T("No team") }), allTeams.map((t) => el("option", { value: t.id, text: `Send to ${t.name}` })));
  const rprio = el("select", { "aria-label": T("Set priority") }, el("option", { value: "", text: T("Leave priority") }), ["high", "urgent"].map((p) => el("option", { value: p, text: `Raise to ${p}` })));
  const rtag = el("input", { placeholder: T("Add tag"), "aria-label": T("Add tag"), size: "10" });
  const say = (r) => { const c = r.conditions, a = r.actions; const when_ = [c.channel && `by ${c.channel}`, c.words && `is about ${c.words.join(" or ")}`, c.tag && `tagged ${c.tag}`, c.emailDomain && `from ${c.emailDomain}`, c.nameContains && `name has ${c.nameContains}`].filter(Boolean).join(" and ") || "everything else";
    const then = [a.teamId && `team ${allTeams.find((t) => t.id === a.teamId)?.name || a.teamId}`, a.assignTo && `person ${people.find((u) => u.id === a.assignTo)?.name || a.assignTo}`, a.addTag && `tag ${a.addTag}`, a.priority && `priority ${a.priority}`].filter(Boolean).join(", ");
    return `${r.ord}. ${r.name}: when ${when_}, then ${then}${r.active ? "" : " (off)"}`; };
  const rulesBox = el("div", { class: "card wide" },
    allRules.map((r) => el("div", { class: "row" }, el("span", { text: say(r) }), el("button", { text: r.active ? "Switch off" : "Switch on", onclick: async () => { await api("/api/desk/routing-rules", { ...r, active: !r.active }); await loadSetup(); } }))),
    el("div", { class: "row", style: "margin-top:10px" }, rname, rchannel), rwords, rdomain, el("div", { class: "row", style: "margin-top:8px" }, rteam, rprio, rtag),
    el("button", { style: "margin-top:8px", text: T("Add rule"), onclick: async () => {
      const out = await api("/api/desk/routing-rules", { name: rname.value, ord: allRules.length + 1, conditions: { channel: rchannel.value || undefined, words: rwords.value.split(",").map((x) => x.trim()).filter(Boolean), emailDomain: rdomain.value || undefined }, actions: { teamId: rteam.value ? Number(rteam.value) : undefined, priority: rprio.value || undefined, addTag: rtag.value || undefined } });
      if (!out.ok) return say(out.why); await loadSetup();
    } }));
  const sigArea = el("textarea", { rows: "3", "aria-label": T("Your signature") }); sigArea.value = (await api("/api/desk/signature")).signature || "";
  const sigSaid = el("span", { class: "muted", role: "status" });
  const sigBox = el("div", { class: "card wide" }, sigArea, el("div", { class: "row", style: "margin-top:8px" }, el("button", { text: T("Save signature"), onclick: async () => { const out = await api("/api/desk/signature", { body: sigArea.value }); sigSaid.textContent = out.ok ? "Saved. It is added to your email replies before you approve them." : out.why; } }), sigSaid));
  const ackArea = el("textarea", { rows: "3", "aria-label": T("Acknowledgement text"), placeholder: T("Thanks for writing. A person will read your message and reply.") });
  const ackYes = el("input", { type: "checkbox" }), ackSaid = el("span", { class: "muted", role: "status" });
  const ackBox = el("div", { class: "card wide" }, ackArea, el("label", { class: "row" }, ackYes, " I approve these exact words to be sent once to each new email ticket"),
    el("div", { class: "row" }, el("button", { text: T("Save acknowledgement"), onclick: async () => { const out = await api("/api/desk/acknowledgement", { text: ackArea.value, approve: ackYes.checked }); ackSaid.textContent = out.approved ? "Approved. It will be sent for new email tickets." : "Saved without approval. Nothing will be sent."; } }), ackSaid));
  const boxes = (await api("/api/desk/mailboxes")).mailboxes;
  const bf = (label, type = "text") => el("input", { type, "aria-label": label, placeholder: label });
  const bAddr = bf("Email address", "email"), bImap = bf("IMAP server"), bImapPort = bf("IMAP port (993)", "number"), bSmtp = bf("SMTP server"), bSmtpPort = bf("SMTP port (465)", "number"), bUser = bf("User name"), bPass = bf("Password", "password");
  const boxBox = el("div", { class: "card wide" },
    boxes.map((b) => el("div", { class: "row" }, el("span", { text: `${b.address} · ${b.active ? "on" : "off"} · ${b.last_error ? `last check failed: ${b.last_error}` : b.last_checked ? `checked ${when(b.last_checked)}` : "not checked yet"}` }),
      el("button", { text: T("Check now"), onclick: async () => { const out = await api(`/api/desk/mailboxes/${b.id}/check`, {}); say(out.ok ? `Fetched ${out.fetched}, filed ${out.filed}.` : `It did not work: ${out.why}`); await loadSetup(); } }))),
    el("div", { class: "row", style: "margin-top:10px" }, bAddr, bUser, bPass), el("div", { class: "row", style: "margin-top:8px" }, bImap, bImapPort, bSmtp, bSmtpPort),
    el("button", { style: "margin-top:8px", text: T("Save mailbox"), onclick: async () => { const out = await api("/api/desk/mailboxes", { address: bAddr.value, username: bUser.value || bAddr.value, password: bPass.value, imapHost: bImap.value, imapPort: bImapPort.value, smtpHost: bSmtp.value, smtpPort: bSmtpPort.value }); if (!out.ok) return say(out.why); await loadSetup(); } }));
  const chans = (await api("/api/desk/channels")).channels;
  const qs = el("input", { type: "time", "aria-label": T("Quiet hours start") }), qe = el("input", { type: "time", "aria-label": T("Quiet hours end") }); qs.value = ds.quietStart || ""; qe.value = ds.quietEnd || "";
  const stopArea = el("textarea", { rows: "2", "aria-label": T("Stop confirmation text"), placeholder: T("You will get no more texts from us. Reply START to hear from us again.") });
  const stopYes = el("input", { type: "checkbox" }), textSaid = el("span", { class: "muted", role: "status" });
  const textBox = el("div", { class: "card wide" },
    el("label", {}, "Quiet hours, in the customer's own time (texts are held between these times)", el("div", { class: "row" }, qs, "to", qe)),
    el("label", {}, "The one confirmation a person gets after asking you to stop (optional)", stopArea),
    el("label", { class: "row" }, stopYes, " I approve these exact words to be sent once in answer to a stop request"),
    el("div", { class: "row" }, el("button", { text: T("Save texting rules"), onclick: async () => {
      const cur = await api("/api/desk/settings");
      await api("/api/desk/settings", { ...cur, quietStart: qs.value, quietEnd: qe.value });
      const out = stopArea.value.trim() || stopYes.checked ? await api("/api/desk/stop-confirmation", { text: stopArea.value, approve: stopYes.checked }) : { approved: false };
      textSaid.textContent = `Saved. ${out.approved ? "The confirmation will be sent." : "No confirmation will be sent."}`;
    } }), textSaid));
  const act = await api("/api/desk/actions"), hooks = await api("/api/desk/webhooks");
  const sUrl = el("input", { type: "url", placeholder: T("https://your-shop.example/inbox-api"), "aria-label": T("Order system address") }), sSecret = el("input", { type: "password", placeholder: T("Shared secret (16 characters or more)"), "aria-label": T("Shared secret") });
  sUrl.value = act.connected || "";
  const limitRows = act.actions.map((a) => { const lim = act.limits.find((l) => l.action === a.name) || {}; const amt = el("input", { type: "number", min: "0", "aria-label": `${a.label} largest sum`, placeholder: T("No limit") }), day = el("input", { type: "number", min: "0", "aria-label": `${a.label} a day`, placeholder: T("No limit") }); amt.value = lim.max_amount ?? ""; day.value = lim.max_per_day ?? ""; return { a, amt, day }; });
  const hUrl = el("input", { type: "url", placeholder: T("https://your-system.example/inbox-events"), "aria-label": T("Webhook address") }), hSecret = el("input", { type: "password", placeholder: T("Secret for this webhook"), "aria-label": T("Webhook secret") });
  const sysBox = el("div", { class: "card wide" },
    el("div", { class: "row" }, sUrl, sSecret, el("button", { text: T("Save"), onclick: async () => { const out = await api("/api/desk/connector", { baseUrl: sUrl.value, secret: sSecret.value }); say(out.ok ? "Saved." : out.why); await loadSetup(); } })),
    el("table", {}, el("thead", {}, el("tr", {}, el("th", { text: T("Action") }), el("th", { text: T("Largest sum") }), el("th", { text: T("Most a day") }), el("th", {}))),
      el("tbody", {}, limitRows.map((r) => el("tr", {}, el("td", { text: `${r.a.label}${r.a.changes ? "" : " (changes nothing)"}` }), el("td", {}, r.amt), el("td", {}, r.day),
        el("td", {}, el("button", { text: T("Save limit"), onclick: async () => { const out = await api("/api/desk/action-limits", { action: r.a.name, maxAmount: r.amt.value, maxPerDay: r.day.value }); if (!out.ok) say(out.why); } })))))),
    el("p", { class: "muted small", text: `Tell your own system when things happen (${hooks.events.join(", ")}):` }),
    hooks.webhooks.map((w) => el("div", { class: "row small" }, el("span", { text: `${w.url}: ${w.events.join(", ")}${w.recent && w.recent[0] ? `. Last call ${w.recent[0].ok ? "worked" : `failed (${w.recent[0].error})`}` : ""}${w.active ? "" : " (off)"}` }),
      el("button", { text: w.active ? "Switch off" : "Switch on", "aria-label": `${w.active ? "Switch off" : "Switch on"} the webhook to ${w.url}`, onclick: async () => { const out = await api("/api/desk/webhooks", { id: w.id, active: !w.active }); if (!out.ok) return say(out.why); await loadSetup(); } }))),
    el("div", { class: "row" }, hUrl, hSecret, el("button", { text: T("Add webhook"), onclick: async () => { const out = await api("/api/desk/webhooks", { url: hUrl.value, secret: hSecret.value, events: hooks.events }); if (!out.ok) return say(out.why); await loadSetup(); } })));
  const defs = (await api("/api/desk/fields")).fields;
  const fKey = el("input", { placeholder: T("key, for example plan"), "aria-label": T("Field key") }), fLabel = el("input", { placeholder: T("Label"), "aria-label": T("Field label") });
  const fKind = el("select", { "aria-label": T("Field kind") }, ["text", "number", "date", "choice"].map((k) => el("option", { value: k, text: k }))), fChoices = el("input", { placeholder: T("Choices, comma separated"), "aria-label": T("Choices") });
  const fieldsBox = el("div", { class: "card wide" }, defs.map((d) => el("div", { text: `${d.label} (${d.key}, ${d.kind}${d.choices ? `: ${d.choices.join(", ")}` : ""})` })),
    el("div", { class: "row", style: "margin-top:8px" }, fKey, fLabel, fKind, fChoices, el("button", { text: T("Add field"), onclick: async () => { const out = await api("/api/desk/fields", { key: fKey.value, label: fLabel.value, kind: fKind.value, choices: fChoices.value.split(",").map((x) => x.trim()).filter(Boolean) }); if (!out.ok) return say(out.why); await loadSetup(); } })));
  const fm = await api("/api/desk/forms");
  const formName = el("input", { placeholder: T("Name of the form"), "aria-label": T("Form name") }), formFile = el("input", { type: "file", accept: ".pdf", "aria-label": T("PDF form"), style: "width:auto" });
  const formsBox = el("div", { class: "card wide" },
    fm.forms.map((f) => { const sels = f.blanks.map((b) => { const sel = el("select", { "aria-label": `Where ${b.name} comes from` }, el("option", { value: "", text: T("Not linked") }), fm.sources.map((src) => el("option", { value: src.key, text: src.label, selected: f.links[b.name] === src.key }))); return { b, sel }; });
      return el("details", {}, el("summary", { text: `${f.name}: ${f.blanks.length} blanks, ${Object.keys(f.links).length} linked` }),
        el("table", {}, el("tbody", {}, sels.map((x) => el("tr", {}, el("td", { text: `${x.b.name}${x.b.kind === "tick" ? " (a tick box)" : x.b.options ? ` (${x.b.options.join(" / ")})` : ""}` }), el("td", {}, x.sel))))),
        el("button", { text: T("Save links"), onclick: async () => { const out = await api(`/api/desk/forms/${f.id}/links`, { links: Object.fromEntries(sels.map((x) => [x.b.name, x.sel.value])) }); say(out.ok ? "Saved." : out.why); await loadSetup(); } })); }),
    el("div", { class: "row", style: "margin-top:8px" }, formName, formFile, el("button", { text: T("Upload form"), onclick: async () => {
      const f = formFile.files[0]; if (!f) return say("Choose a PDF form.");
      const bytes = new Uint8Array(await f.arrayBuffer()); let bin = ""; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      const out = await api("/api/desk/forms", { name: formName.value || f.name.replace(/\.pdf$/i, ""), filename: f.name, contentBase64: btoa(bin) }); if (!out.ok) return say(out.why); await loadSetup();
    } })));
  // Bringing history in from another desk.
  const impSource = el("select", { "aria-label": T("Where the file came from") }, [["zendesk", "Zendesk (JSON)"], ["intercom", "Intercom (JSON)"], ["chatwoot", "Chatwoot (JSON)"], ["mbox", "A mailbox file (mbox)"]].map(([v, t]) => el("option", { value: v, text: t })));
  const impFile = el("input", { type: "file", "aria-label": T("Export file"), accept: ".json,.mbox,.txt", style: "width:auto" });
  const impOwn = el("input", { "aria-label": T("Your own addresses"), placeholder: T("For a mailbox file: your own addresses, with commas") });
  const impSaid = el("div", { role: "status" });
  const impRun = async (dryRun) => {
    const f = impFile.files[0];
    if (!f) { impSaid.replaceChildren(el("p", { class: "error", text: T("Choose a file.") })); return; }
    if (f.size > 7_000_000) { impSaid.replaceChildren(el("p", { class: "error", text: T("That file is over 7 MB. Use the command in docs/importing.md for large files.") })); return; }
    impSaid.replaceChildren(el("p", { class: "muted", text: T("Reading...") }));
    try {
      const content = await f.text(), big = !dryRun && content.length > 300_000;
      let out = await api("/api/desk/import", { source: impSource.value, content, ownAddresses: impOwn.value.split(",").map((x) => x.trim()).filter(Boolean), dryRun, background: big });
      if (out.background) {
        // A large file is filed in the background. Ask how it is going until it is done.
        impSaid.replaceChildren(el("p", { class: "muted", text: `Filing ${out.tickets} tickets in the background. You can leave this page; it carries on.` }));
        for (;;) {
          await new Promise((r) => setTimeout(r, 1500));
          const job = await api(`/api/desk/jobs/${out.jobId}`);
          if (job.state === "done") { out = job.result; break; }
          if (job.state === "failed") { out = { ok: false, why: `The import did not finish: ${job.error || "no reason was recorded"}` }; break; }
        }
      }
      const n = (count, one, many) => `${count} ${count === 1 ? one : many}`;
      const counts = out.ok ? `${n(out.tickets, "ticket", "tickets")}, ${n(out.messages, "message", "messages")} and ${n(out.notes, "internal note", "internal notes")}` : "";
      impSaid.replaceChildren(...[
        el("div", { class: out.ok ? "notice ok" : "notice", text: !out.ok ? out.why : dryRun ? `This file has ${counts}. Nothing was written. Press Import to file them.`
          : `Filed ${counts}, with ${n(out.customers, "new customer", "new customers")}. Already here from an earlier run: ${out.alreadyThere}. Nothing was sent to anyone.` }),
        (out.problems || []).length > 0 && el("details", {}, el("summary", { text: `${n(out.problems.length, "thing", "things")} to know` }), el("ul", {}, out.problems.map((p) => el("li", { class: "small", text: p }))))].filter(Boolean));
    } catch (e) { impSaid.replaceChildren(el("p", { class: "error", text: e.message })); }
  };
  const importCard = el("div", { class: "card wide" }, el("h3", { text: T("Bring history in from another desk") }),
    el("p", { class: "muted", text: T("Old tickets come in as history: with their dates, who said what, internal notes and tags. Importing sends nothing, drafts nothing and alerts nobody. The same file can be run twice safely. Read docs/importing.md first.") }),
    el("div", { class: "row" }, impSource, impFile), el("label", {}, "", impOwn),
    el("div", { class: "row" }, el("button", { text: T("Look first (writes nothing)"), onclick: () => impRun(true) }), el("button", { class: "primary", text: T("Import"), onclick: async () => { if (await askYes("File this history into the desk? It cannot be undone in one step.")) impRun(false); } })), impSaid);

  const startCard = await firstRunCard(loadSetup).catch(() => null);
  $("#setup").replaceChildren(
    startCard,
    el("h3", { text: T("Website chat") }), el("p", { class: "muted", text: T("Paste this before the closing body tag of your site. The chat answers from your live articles and hands off to a person when it does not know.") }),
    el("pre", { class: "code", text: `<script src="${origin}/widget.js" data-chat-key="${me.chatKey}" async></script>` }),
    el("p", {}, el("a", { href: "/demo-site.html", target: "_blank", text: T("Open the demo website") })),
    el("h3", { text: T("Rules for the AI") }), el("p", { class: "muted", text: T("These are checked in code after the AI answers. One phrase or topic per line.") }), rulesForm,
    el("h3", { text: T("Hours and targets") }), el("p", { class: "muted", text: T("Targets count business time only. Leave a box empty to switch that target off.") }), deskForm,
    el("h3", { text: T("Teams") }), teamsBox,
    el("h3", { text: T("Routing rules") }), el("p", { class: "muted", text: T("Read in order on every customer message. A rule never takes a ticket from the person or team that has it.") }), rulesBox,
    el("h3", { text: T("Your order system, and what the desk may do in it") }), el("p", { class: "muted", text: T("Every action is proposed in words first and runs only when a person approves it, once. See docs/actions.md for what your system must answer.") }), sysBox,
    el("h3", { text: T("Customer fields") }), fieldsBox,
    el("h3", { text: T("Forms") }), el("p", { class: "muted", text: T("Upload your own PDF form, then say once which fact goes in which blank. Filling a form never calls the AI.") }), formsBox,
    importCard,
    el("h3", { text: T("Help page") }), el("p", { class: "muted", text: T("A public page of your live articles, with search. Link to it from your site.") }),
    el("p", {}, el("a", { href: `/help.html?key=${encodeURIComponent(me.chatKey)}`, target: "_blank", text: `${origin}/help.html?key=${me.chatKey}` })),
    el("h3", { text: T("Your signature") }), sigBox,
    el("h3", { text: T("Acknowledgement") }), el("p", { class: "muted", text: T("The one mail that can go without a press of Send: a fixed \"we got your message\" for a new email ticket. It goes only if you approve its exact words here. Change the words and the approval is cleared.") }), ackBox,
    el("h3", { text: T("Connect a mailbox") }), el("p", { class: "muted", text: T("Your own email account, read over IMAP and sent through over SMTP. The password is stored encrypted and never shown again. Real sending also needs INBOX_LIVE_SEND=yes.") }), boxBox,
    el("h3", { text: T("Email") }), el("p", { class: "muted", text: T("Forward your support address to this signed address. Mail to it lands here as a conversation with a draft.") }),
    el("pre", { class: "code", text: me.forwardingAddress }),
    el("h3", { text: T("Text and messaging channels") }), el("p", { class: "muted", text: T("Messages to these lines land here. A stop request is honoured at once. Point each provider at its address below.") }),
    el("table", {}, el("tbody", {}, chans.map((ch) => el("tr", {}, el("td", { text: ch.label }), el("td", { text: ch.line || "No line set" }), el("td", {}, el("code", { text: `${origin}${ch.address}` })),
      el("td", { text: ch.liveKeysSet ? "Keys set" : "No keys: approved messages go to the catcher" }), el("td", { text: ch.replyWindowHours ? `Replies only within ${ch.replyWindowHours} hours` : "" }),
      el("td", {}, ch.name !== "text" && el("button", { text: T("Set line"), onclick: async () => { const line = await askText(`This account's ${ch.label} number or handle:`, ch.line || ""); if (!line) return; const out = await api(`/api/desk/channels/${ch.name}/line`, { line }); if (!out.ok) say(out.why); await loadSetup(); } })))))),
    el("h3", { text: T("Texting rules") }), textBox,
    el("h3", { text: T("Model") }), el("pre", { class: "code", text: me.model }),
    el("h3", { text: T("Sending") }), el("pre", { class: "code", text: me.sending }));
}

start();
