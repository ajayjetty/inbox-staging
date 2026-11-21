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
async function api(path, body) {
  const res = await fetch(path, body === undefined ? {} : { method: "POST", headers: { "content-type": "application/json", "x-inbox": "1" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== "/api/login") { showSignIn(); throw new Error("signed out"); }
  if (!res.ok) throw new Error(data.error || "Something went wrong.");
  return data;
}
const when = (t) => new Date(t).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
const CHANNEL = { web: "Website chat", email: "Email", text: "Text" };
const SENDER = { customer: "Customer", ai: "AI answer", person: "Team", system: "" };

let me = null, openId = null, timer = null;

function showSignIn() { $("#desk").hidden = true; $("#signin").hidden = false; clearInterval(timer); }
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
}

$("#signin-form").addEventListener("submit", async (e) => {
  e.preventDefault(); $("#signin-error").textContent = "";
  try { await api("/api/login", { email: $("#email").value, password: $("#password").value }); $("#password").value = ""; await start(); }
  catch (err) { $("#signin-error").textContent = err.message; }
});
$("#signout").addEventListener("click", async () => { await api("/api/logout", {}).catch(() => {}); openId = null; showSignIn(); });

for (const b of document.querySelectorAll(".tab")) b.addEventListener("click", () => {
  for (const t of document.querySelectorAll(".tab")) t.classList.toggle("on", t === b);
  for (const m of document.querySelectorAll("main")) m.hidden = m.id !== `tab-${b.dataset.tab}`;
  ({ knowledge: loadArticles, sent: loadSent, audit: loadAudit, setup: loadSetup, conversations: loadList })[b.dataset.tab]().catch((e) => alert(e.message));
});

const STATUS = { open: "Open", waiting_us: "Waiting on us", waiting_customer: "Waiting on customer", solved: "Solved", closed: "Closed" };
let team = [], savedReplies = [];
function filterQuery() {
  const p = new URLSearchParams();
  for (const [k, id] of [["q", "#f-q"], ["view", "#f-view"], ["status", "#f-status"], ["tag", "#f-tag"]]) { const v = $(id).value.trim(); if (v && v !== "all") p.set(k, v); }
  const s = p.toString();
  return s ? `?${s}` : "";
}
let filterTimer = null;
$("#filters").addEventListener("submit", (e) => e.preventDefault());
$("#filters").addEventListener("input", () => { clearTimeout(filterTimer); filterTimer = setTimeout(() => loadList(true).catch(() => {}), 250); });

async function loadList(quiet) {
  if (!team.length) { team = (await api("/api/desk/team")).team; savedReplies = (await api("/api/desk/saved-replies")).replies; }
  const { conversations } = await api(`/api/desk/conversations${filterQuery()}`);
  const list = $("#list");
  list.replaceChildren(...conversations.map((c) => el("li", { class: `${c.unread ? "unread " : ""}${c.id === openId ? "on" : ""}`, tabindex: "0", role: "button",
    onclick: () => openConversation(c.id), onkeydown: (e) => { if (e.key === "Enter") openConversation(c.id); } },
    el("div", { class: "who" }, el("span", { text: c.who }), el("span", { class: "tag", text: CHANNEL[c.channel] }),
      c.needsPerson && el("span", { class: "tag warn", text: "Needs a person" }),
      c.waitingDraft && el("span", { class: "tag ok", text: "Draft waiting" }),
      c.takenOver && el("span", { class: "tag", text: "Taken over" }),
      (c.priority === "high" || c.priority === "urgent") && el("span", { class: `tag ${c.priority}`, text: c.priority === "urgent" ? "Urgent" : "High" })),
    el("div", { class: "last", text: `${({ ai: "AI: ", person: "Team: " })[c.lastFrom] || ""}${c.last}` }),
    el("div", { class: "muted small", text: `${STATUS[c.status] || c.status} · ${c.assignedTo ? (team.find((u) => u.id === c.assignedTo)?.name || "Assigned") : "Unassigned"} · ${when(c.at)}${c.tags.length ? ` · ${c.tags.join(", ")}` : ""}` }))));
  if (!conversations.length) list.append(el("li", { class: "muted", text: filterQuery() ? "Nothing matches." : "No conversations yet." }));
  if (!quiet && openId == null && conversations[0]) await openConversation(conversations[0].id);
}

let notice = null;
async function openConversation(id, keepNotice) {
  if (!keepNotice) notice = null;
  // Do not redraw over words a person is typing.
  openId = id;
  const { conversation: c, messages, drafts, optedOut, tags, notes } = await api(`/api/desk/conversations/${id}`);
  const again = async () => { await openConversation(id); };
  const post = async (path, body) => { const out = await api(`/api/desk/conversations/${id}/${path}`, body); if (out.ok === false) alert(out.why || "That did not work."); await again(); };
  const who = c.visitor_name || c.visitor_email || c.visitor_phone || "A visitor";
  const draft = drafts[0];
  const box = el("textarea", { id: "reply", "aria-label": "Reply", placeholder: "Write a reply. It is sent only when you press Send." });
  box.value = draft ? draft.body : "";
  const send = el("button", { class: "primary", text: draft ? "Send this reply" : "Send", onclick: async () => {
    send.disabled = true;
    try {
      const body = box.value.trim();
      const out = draft ? await api(`/api/desk/drafts/${draft.id}/send`, { body }) : await api(`/api/desk/conversations/${id}/reply`, { body });
      notice = out.sent ? { ok: true, text: c.channel === "web" ? "Sent to the visitor's chat." : `Sent by ${out.carrier === "catcher" ? "the local catcher (see the Sent tab; nothing left this machine)" : out.carrier}.` }
        : { ok: !!out.already, text: out.refused || "Nothing was sent." };
    } catch (err) { notice = { ok: false, text: err.message }; }
    await openConversation(id, true); await loadList(true);
  } });
  const composer = el("div", { class: "composer" },
    notice && el("div", { class: `notice ${notice.ok ? "ok" : ""}`, role: "status", text: notice.text }),
    optedOut && el("div", { class: "notice", text: "This person has asked not to be contacted on this channel. A reply will be refused." }),
    el("div", { class: "draft-label" },
      el("span", { text: draft ? (draft.made_by === "model" ? "Draft written by the AI. Read it, change it if you like, then send." : "Your draft.") : "Your reply" }),
      draft && draft.source_title && el("span", { class: "tag ok", text: `From the article: ${draft.source_title}` }),
      draft && draft.made_by === "model" && !draft.source_title && el("span", { class: "tag warn", text: "No article covered this. Check the wording." })),
    savedReplies.length > 0 && el("div", { class: "row tools" }, el("select", { "aria-label": "Saved replies", onchange: async (e) => {
      const rid = Number(e.target.value); e.target.value = "";
      if (!rid) return;
      const out = await api(`/api/desk/saved-replies/${rid}/fill`, { conversationId: id });
      if (out.ok === false) return alert(out.why);
      box.value = out.text; box.focus();
      if (out.missing.length) alert(`Fill in before sending: ${out.missing.join(", ")}`);
    } }, el("option", { value: "", text: "Insert a saved reply" }), savedReplies.map((r) => el("option", { value: r.id, text: r.title })))),
    box,
    el("div", { class: "row", style: "margin-top:8px" }, send,
      draft && el("button", { class: "danger", text: "Discard draft", onclick: async () => { await api(`/api/desk/drafts/${draft.id}/discard`, {}); await openConversation(id); await loadList(true); } }),
      !draft && c.channel !== "web" && el("button", { text: "Ask the AI for a draft", onclick: async () => { await api(`/api/desk/conversations/${id}/draft`, {}); await openConversation(id); await loadList(true); } }),
      el("span", { class: "spacer" }),
      el("span", { class: "muted small", text: c.channel === "email" ? `Goes by email to ${c.visitor_email || "?"}` : c.channel === "text" ? `Goes by text to ${c.visitor_phone || "?"}` : "Goes into the visitor's chat window" })));
  const items = [...messages, ...notes.map((n) => ({ ...n, sender: "note" }))].sort((x, y) => new Date(x.created_at) - new Date(y.created_at));
  const msgs = el("div", { class: "msgs" }, items.map((m) => m.sender === "note"
    ? el("div", { class: "msg note" }, el("span", { class: "meta", text: `Internal note by ${m.author} · ${when(m.created_at)} · never sent to the customer` }), m.body)
    : el("div", { class: `msg ${m.sender}` },
    SENDER[m.sender] && el("span", { class: "meta", text: `${SENDER[m.sender]} · ${when(m.created_at)}` }),
    m.body,
    m.source_passage && el("span", { class: "src", text: "Answered from the knowledge base." }),
    m.note && el("span", { class: "src", text: m.note }))));
  const sel = (label, options, value, onchange) => el("select", { "aria-label": label, onchange: (e) => onchange(e.target.value) }, options.map(([v, text]) => el("option", { value: v, text, selected: String(v) === String(value) })));
  const tagBox = el("input", { placeholder: "Add a tag", "aria-label": "Add a tag", size: "10", onkeydown: (e) => { if (e.key === "Enter" && e.target.value.trim()) post("tags", { tag: e.target.value }); } });
  const bar = el("div", { class: "ticket-bar" },
    sel("Status", Object.entries(STATUS), c.status, (v) => post("status", { status: v })),
    sel("Assigned to", [["", "Unassigned"], ...team.map((u) => [u.id, u.name])], c.assigned_to ?? "", (v) => post("assign", { userId: v ? Number(v) : null })),
    sel("Priority", [["low", "Low"], ["normal", "Normal"], ["high", "High"], ["urgent", "Urgent"]], c.priority, (v) => post("priority", { priority: v, dueAt: c.due_at })),
    tags.map((t) => el("span", { class: "tag" }, t, el("button", { "aria-label": `Remove tag ${t}`, text: "\u00d7", onclick: () => post("tags", { tag: t, add: false }) }))),
    tagBox, el("span", { class: "spacer" }),
    el("button", { text: "Add internal note", onclick: () => { const body = prompt("Internal note (the customer never sees it):"); if (body && body.trim()) post("notes", { body }); } }));
  $("#thread").replaceChildren(
    el("div", { class: "thread-head" }, el("h2", { text: who }), el("span", { class: "tag", text: CHANNEL[c.channel] }),
      c.subject && el("span", { class: "muted", text: c.subject }), el("span", { class: "spacer" }),
      c.channel === "web" && el("button", { text: c.taken_over_by ? "Hand back to the AI" : "Take over from the AI", onclick: async () => { await api(`/api/desk/conversations/${id}/takeover`, { take: !c.taken_over_by }); await openConversation(id); await loadList(true); } }),
      el("span", { class: "muted small", text: `Ticket ${c.id}` })),
    bar, msgs, composer);
  msgs.scrollTop = msgs.scrollHeight;
  if (!keepNotice) loadList(true).catch(() => {});
}

async function loadArticles() {
  const { articles } = await api("/api/desk/articles");
  $("#articles").replaceChildren(...articles.map((a) => el("div", { class: "article" },
    el("h3", {}, el("span", { text: a.title }), el("span", { class: `tag ${a.state === "live" ? "ok" : ""}`, text: a.state === "live" ? "Live" : "Draft" }),
      el("button", { text: "Edit", onclick: () => { $("#article-id").value = a.id; $("#article-title").value = a.title; $("#article-body").value = a.body; $("#article-live").checked = a.state === "live"; $("#article-form-title").textContent = "Edit article"; $("#article-title").focus(); } })),
    el("div", { text: a.body }))));
}
const clearArticle = () => { $("#article-id").value = ""; $("#article-title").value = ""; $("#article-body").value = ""; $("#article-live").checked = true; $("#article-form-title").textContent = "New article"; };
$("#article-clear").addEventListener("click", clearArticle);
$("#article-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  try { await api("/api/desk/articles", { id: Number($("#article-id").value) || undefined, title: $("#article-title").value, body: $("#article-body").value, state: $("#article-live").checked ? "live" : "draft" }); clearArticle(); await loadArticles(); }
  catch (err) { alert(err.message); }
});

async function loadSent() {
  const { outbox } = await api("/api/desk/outbox");
  $("#sent-note").textContent = me.sending === "live" ? "Messages handed to your carriers." : "Sending is in catcher mode: approved messages are kept here and nothing leaves this machine.";
  $("#outbox").replaceChildren(...(outbox.length ? outbox.map((o) => el("div", { class: "sent" },
    el("div", { class: "muted small", text: `${CHANNEL[o.channel] || o.channel} to ${o.recipient} · ${when(o.created_at)} · ${o.carrier}` }),
    o.subject && el("strong", { text: `${o.subject}\n` }), o.body)) : [el("p", { class: "muted", text: "Nothing has been sent yet." })]));
}

async function loadAudit() {
  const { audit } = await api("/api/desk/audit");
  $("#audit tbody").replaceChildren(...audit.map((a) => el("tr", {}, el("td", { text: when(a.at) }), el("td", { text: a.actor }), el("td", { text: a.action.replaceAll("_", " ") }),
    el("td", { text: a.conversation_id ?? "" }), el("td", {}, el("code", { text: Object.keys(a.detail || {}).length ? JSON.stringify(a.detail) : "" })))));
}

async function loadSetup() {
  const origin = location.origin;
  $("#setup").replaceChildren(
    el("h3", { text: "Website chat" }), el("p", { class: "muted", text: "Paste this before the closing body tag of your site. The chat answers from your live articles and hands off to a person when it does not know." }),
    el("pre", { class: "code", text: `<script src="${origin}/widget.js" data-chat-key="${me.chatKey}" async></script>` }),
    el("p", {}, el("a", { href: "/demo-site.html", target: "_blank", text: "Open the demo website" })),
    el("h3", { text: "Email" }), el("p", { class: "muted", text: "Forward your support address to this signed address. Mail to it lands here as a conversation with a draft." }),
    el("pre", { class: "code", text: me.forwardingAddress }),
    el("h3", { text: "Text" }), el("p", { class: "muted", text: "Texts to this line land here. A stop request is honoured at once." }),
    el("pre", { class: "code", text: me.textLine || "No text line set" }),
    el("h3", { text: "Model" }), el("pre", { class: "code", text: me.model }),
    el("h3", { text: "Sending" }), el("pre", { class: "code", text: me.sending }));
}

start();
