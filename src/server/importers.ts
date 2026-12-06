/**
 * Bringing history in from another desk.
 *
 * Four readers turn an export into one plain shape (`ImportedTicket`), and one writer files that shape. The readers
 * follow the field names of each product's public API objects. They were written against made-up files in those
 * shapes (examples/import), not against an export from a real account: expect to adjust them on first real use.
 *
 * What an import never does: send anything, make a draft, raise an alert, call a webhook, start a timer, or count
 * as a customer writing in. It is history. Running the same file twice files nothing the second time.
 */
import crypto from "node:crypto";
import { withAccount } from "./db";
import { auditIn } from "./audit";
import { noteContact } from "./conversations";
import { htmlToText } from "./emailAddress";
import { redact } from "./privacy";
import type { Staff } from "./auth";

export const IMPORT_SOURCES = ["zendesk", "intercom", "chatwoot", "mbox"] as const;
export type ImportSource = (typeof IMPORT_SOURCES)[number];
type ImportedMessage = { from: "customer" | "person" | "note"; body: string; at: Date; author?: string | null };
type ImportedTicket = {
  externalId: string; subject: string | null; status: "open" | "waiting_us" | "waiting_customer" | "solved" | "closed";
  createdAt: Date; customer: { name?: string | null; email?: string | null; phone?: string | null }; tags: string[]; messages: ImportedMessage[];
};
export type Parsed = { tickets: ImportedTicket[]; problems: string[] };

const arr = (v: unknown): any[] => (Array.isArray(v) ? v : []);
const date = (v: unknown): Date | null => { if (v == null || v === "") return null; const d = typeof v === "number" ? new Date(v < 1e11 ? v * 1000 : v) : new Date(String(v)); return Number.isNaN(d.getTime()) ? null : d; };
const plain = (html: unknown, text?: unknown): string => (typeof text === "string" && text.trim() ? text : /<[a-z][^>]*>/i.test(String(html ?? "")) ? htmlToText(String(html)) : String(html ?? "")).trim();
const tagsOf = (v: unknown): string[] => [...new Set(arr(v).map((t) => String(typeof t === "object" && t ? (t as any).name ?? (t as any).title ?? "" : t).normalize("NFC").toLowerCase().trim().replace(/[^\p{L}\p{M}\p{N}_-]+/gu, "-").replace(/^-|-$/g, "").slice(0, 40)).filter(Boolean))].slice(0, 20);
const finish = (source: string, t: Partial<ImportedTicket> & { externalId: string }, problems: string[]): ImportedTicket | null => {
  const messages = (t.messages ?? []).filter((m) => m.body && m.at).sort((a, b) => a.at.getTime() - b.at.getTime());
  if (!messages.length) { problems.push(`${source} ${t.externalId}: no messages with text and a date, left out`); return null; }
  const undated = (t.messages ?? []).filter((m) => m.body && !m.at).length;
  if (undated) problems.push(`${source} ${t.externalId}: ${undated} message${undated === 1 ? " has" : "s have"} no date and ${undated === 1 ? "was" : "were"} left out`);
  if (!t.customer?.email && !t.customer?.phone) problems.push(`${source} ${t.externalId}: no email or phone for the customer, filed without a customer record`);
  return { externalId: t.externalId, subject: t.subject ?? null, status: t.status ?? "closed", createdAt: t.createdAt ?? messages[0].at, customer: t.customer ?? {}, tags: t.tags ?? [], messages };
};

/** Zendesk: `tickets`, `users`, and comments either inside each ticket or as a `comments` list with `ticket_id`. */
export function parseZendesk(data: any): Parsed {
  const problems: string[] = [], users = new Map<string, any>(arr(data?.users).map((u) => [String(u.id), u]));
  const loose = new Map<string, any[]>();
  for (const c of arr(data?.comments)) { const k = String(c.ticket_id); loose.set(k, [...(loose.get(k) ?? []), c]); }
  const status: Record<string, ImportedTicket["status"]> = { new: "open", open: "open", pending: "waiting_customer", hold: "waiting_us", solved: "solved", closed: "closed" };
  const tickets = arr(data?.tickets ?? data).flatMap((t) => {
    if (t?.id == null) { problems.push("zendesk: a ticket with no id, left out"); return []; }
    const requester = users.get(String(t.requester_id)) ?? {};
    let comments = [...arr(t.comments), ...(loose.get(String(t.id)) ?? [])];
    // The description is the first message. Zendesk's own comment list repeats it; a partial export may not.
    if (t.description && !comments.some((c) => String(c.body ?? c.plain_body ?? "").trim() === String(t.description).trim())) comments = [{ author_id: t.requester_id, body: t.description, public: true, created_at: t.created_at }, ...comments];
    const messages = comments.map((c): ImportedMessage => {
      const author = users.get(String(c.author_id)), staff = author ? author.role !== "end-user" : String(c.author_id) !== String(t.requester_id);
      return { from: c.public === false ? "note" : staff ? "person" : "customer", body: plain(c.html_body, c.plain_body ?? c.body), at: date(c.created_at)!, author: author?.name ?? null };
    });
    const out = finish("zendesk", { externalId: String(t.id), subject: t.subject ?? t.raw_subject ?? null, status: status[String(t.status)] ?? "closed", createdAt: date(t.created_at) ?? undefined, customer: { name: requester.name, email: requester.email, phone: requester.phone }, tags: tagsOf(t.tags), messages }, problems);
    return out ? [out] : [];
  });
  return { tickets, problems };
}

/** Intercom: `conversations`, each with `source` (the first message) and `conversation_parts.conversation_parts`. */
function parseIntercom(data: any): Parsed {
  const problems: string[] = [];
  const who = (a: any): "customer" | "person" => (["user", "lead", "contact"].includes(String(a?.type)) ? "customer" : "person");
  const tickets = arr(data?.conversations ?? data).flatMap((c) => {
    if (c?.id == null) { problems.push("intercom: a conversation with no id, left out"); return []; }
    const first = c.source ?? {}, parts = arr(c.conversation_parts?.conversation_parts ?? c.conversation_parts);
    const contact = [first.author, ...parts.map((p) => p.author), ...arr(c.contacts?.contacts)].find((a) => a && who(a) === "customer" && (a.email || a.phone)) ?? first.author ?? {};
    const messages: ImportedMessage[] = [];
    if (first.body) messages.push({ from: who(first.author), body: plain(first.body), at: date(c.created_at)!, author: first.author?.name ?? null });
    let skipped = 0;
    for (const p of parts) {
      if (!["comment", "note"].includes(String(p.part_type)) || !p.body) { skipped++; continue; }
      messages.push({ from: p.part_type === "note" ? "note" : who(p.author), body: plain(p.body), at: date(p.created_at)!, author: p.author?.name ?? null });
    }
    void skipped; // assignments, closes and the like carry no words; they are left out without comment
    const state = String(c.state), open = c.open === true || state === "open";
    const out = finish("intercom", { externalId: String(c.id), subject: first.subject ? plain(first.subject) : null, status: open ? "open" : state === "snoozed" ? "waiting_customer" : "closed", createdAt: date(c.created_at) ?? undefined, customer: { name: contact.name, email: contact.email, phone: contact.phone }, tags: tagsOf(c.tags?.tags ?? c.tags), messages }, problems);
    return out ? [out] : [];
  });
  return { tickets, problems };
}

/** Chatwoot: conversations with `meta.sender` and `messages`; `message_type` 0 is incoming, 1 outgoing, 2 and 3 are not messages. */
export function parseChatwoot(data: any): Parsed {
  const problems: string[] = [];
  const status: Record<string, ImportedTicket["status"]> = { open: "open", pending: "waiting_us", snoozed: "waiting_customer", resolved: "solved" };
  const tickets = arr(data?.conversations ?? data?.data?.payload ?? data?.payload ?? data).flatMap((c) => {
    if (c?.id == null) { problems.push("chatwoot: a conversation with no id, left out"); return []; }
    const sender = c.meta?.sender ?? c.contact ?? {};
    const messages = arr(c.messages).flatMap((m): ImportedMessage[] => {
      const kind = m.message_type === 0 || m.message_type === "incoming" ? "customer" : m.message_type === 1 || m.message_type === "outgoing" ? "person" : null;
      if (!kind || !m.content) return [];
      return [{ from: m.private ? "note" : kind, body: plain(m.content), at: date(m.created_at)!, author: m.sender?.name ?? null }];
    });
    const out = finish("chatwoot", { externalId: String(c.id), subject: c.additional_attributes?.mail_subject ?? null, status: status[String(c.status)] ?? "closed", createdAt: date(c.created_at) ?? undefined, customer: { name: sender.name, email: sender.email, phone: sender.phone_number }, tags: tagsOf(c.labels), messages }, problems);
    return out ? [out] : [];
  });
  return { tickets, problems };
}

/**
 * A mailbox file. Messages are grouped into threads by their headers. `ownAddresses` says which senders are the
 * business: their mail is filed as the team's replies. With none given, every message is filed as from a customer.
 */
export async function parseMbox(text: string, ownAddresses: string[] = []): Promise<Parsed> {
  const { simpleParser } = await import("mailparser");
  const problems: string[] = [], own = new Set(ownAddresses.map((a) => a.trim().toLowerCase()).filter(Boolean));
  // A new message starts at a line of the form "From someone Tue Mar 02 ..." at the top of the file or after a
  // blank line. Asking for the day of the week keeps an ordinary sentence that starts with "From" from splitting a message.
  const raw = text.replace(/\r\n/g, "\n").split(/(?:^|\n\n)(?=From \S+ +(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun) .*\n)/).map((p) => p.replace(/^From .*\n/, "").replace(/^>(>*From )/gm, "$1")).filter((p) => p.trim());
  type Mail = { id: string | null; refs: string[]; from: string; name: string | null; subject: string; body: string; at: Date | null; files: number };
  const mails: Mail[] = [];
  for (const [i, source] of raw.entries()) {
    try {
      const p = await simpleParser(source);
      const refs = [...(Array.isArray(p.references) ? p.references : p.references ? [p.references] : []), ...(p.inReplyTo ? [p.inReplyTo] : [])];
      mails.push({ id: p.messageId ?? null, refs, from: (p.from?.value?.[0]?.address ?? "").toLowerCase(), name: p.from?.value?.[0]?.name || null, subject: p.subject ?? "", body: plain(p.html || "", p.text), at: p.date ?? null, files: p.attachments?.length ?? 0 });
    } catch (e) { problems.push(`mbox: message ${i + 1} could not be read (${(e as Error).message}), left out`); }
  }
  // Each message joins the thread of the first message it refers to that we have; otherwise it starts one.
  const threadOf = new Map<string, string>(), threads = new Map<string, Mail[]>();
  const bare = (s: string) => s.replace(/^\s*((re|fwd?|aw|sv):\s*)+/i, "").trim().toLowerCase();
  for (const m of [...mails].sort((a, b) => (a.at?.getTime() ?? 0) - (b.at?.getTime() ?? 0))) {
    let key = m.refs.map((r) => threadOf.get(r)).find(Boolean);
    if (!key) {
      // No header ties it to a message we have: fall back to the same subject from the same outside address.
      const other = m.from && !own.has(m.from) ? m.from : "", subject = bare(m.subject);
      const bySubject = other && subject ? `s:${subject}|${other}` : null;
      key = bySubject ?? m.id ?? `n:${crypto.randomUUID()}`;
    }
    if (m.id) threadOf.set(m.id, key);
    threads.set(key, [...(threads.get(key) ?? []), m]);
  }
  let files = 0;
  const tickets = [...threads.entries()].flatMap(([key, list]) => {
    const customer = list.find((m) => m.from && !own.has(m.from));
    files += list.reduce((n, m) => n + m.files, 0);
    if (list.some((m) => !m.at)) problems.push(`mbox: a message in "${list[0].subject}" has no date; it is left out`);
    const out = finish("mbox", { externalId: crypto.createHash("sha256").update(list[0].id ?? key).digest("hex").slice(0, 32), subject: list[0].subject.replace(/^\s*((re|fwd?):\s*)+/i, "").slice(0, 200) || null, status: "closed", customer: customer ? { name: customer.name, email: customer.from } : {},
      messages: list.filter((m) => m.at).map((m) => ({ from: own.has(m.from) ? "person" as const : "customer" as const, body: m.body, at: m.at!, author: m.name })) }, problems);
    return out ? [out] : [];
  });
  if (files) problems.push(`mbox: ${files} attached file${files === 1 ? " was" : "s were"} not imported`);
  if (!own.size) problems.push("mbox: no addresses of your own were given, so every message was filed as from a customer");
  return { tickets, problems };
}

export async function parseExport(source: ImportSource, content: string, options: { ownAddresses?: string[] } = {}): Promise<Parsed> {
  if (source === "mbox") return parseMbox(content, options.ownAddresses);
  let data: unknown;
  try { data = JSON.parse(content); } catch { return { tickets: [], problems: ["The file is not valid JSON."] }; }
  return source === "zendesk" ? parseZendesk(data) : source === "intercom" ? parseIntercom(data) : parseChatwoot(data);
}

export type ImportResult = { ok: boolean; why?: string; tickets: number; messages: number; notes: number; customers: number; alreadyThere: number; problems: string[] };

/** File the history. Nothing here sends, drafts, alerts or calls out. */
export async function importHistory(staff: Staff, source: ImportSource, parsed: Parsed): Promise<ImportResult> {
  const out: ImportResult = { ok: true, tickets: 0, messages: 0, notes: 0, customers: 0, alreadyThere: 0, problems: parsed.problems.slice(0, 200) };
  if (parsed.tickets.length > 20_000) return { ...out, ok: false, why: "More than 20,000 tickets in one file. Split it." };
  await withAccount(staff.accountId, async (q) => {
    const customersBefore = Number((await q.query(`SELECT count(*)::int AS n FROM customers`)).rows[0].n);
    for (const t of parsed.tickets) {
      const first = (await q.query<{ id: number }>(`INSERT INTO inbound_seen (account_id, provider_key) VALUES ($1,$2) ON CONFLICT DO NOTHING RETURNING id`, [staff.accountId, `import:${source}:${t.externalId}`])).rows[0];
      if (!first) { out.alreadyThere++; continue; }
      const channel = t.customer.email || !t.customer.phone ? "email" : "text";
      const last = t.messages[t.messages.length - 1].at, done = t.status === "solved" || t.status === "closed";
      const c = (await q.query<{ id: number }>(`INSERT INTO conversations (account_id, channel, visitor_key, subject, status, created_at, last_message_at, solved_at, seen_at, imported_from)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,now(),$9) RETURNING id`, [staff.accountId, channel, `imp_${crypto.createHash("sha256").update(`${source}:${t.externalId}`).digest("base64url").slice(0, 40)}`, t.subject ? redact(t.subject).text.slice(0, 200) : null, t.status, t.createdAt, last, done ? last : null, source])).rows[0];
      await q.query(`UPDATE inbound_seen SET conversation_id = $2 WHERE id = $1`, [first.id, c.id]);
      if (t.customer.email || t.customer.phone) await noteContact(q, staff.accountId, c.id, t.customer);
      else if (t.customer.name) await q.query(`UPDATE conversations SET visitor_name = $2 WHERE id = $1`, [c.id, String(t.customer.name).slice(0, 255)]);
      let lastCustomerId: number | null = null;
      for (const m of t.messages) {
        const body = redact(m.body).text.slice(0, 100_000);
        if (m.from === "note") { await q.query(`INSERT INTO notes (account_id, conversation_id, user_id, author, body, created_at) VALUES ($1,$2,$3,$4,$5,$6)`, [staff.accountId, c.id, staff.userId, `Imported from ${source}${m.author ? `: ${m.author}` : ""}`.slice(0, 200), body, m.at]); out.notes++; continue; }
        const id = (await q.query<{ id: number }>(`INSERT INTO messages (account_id, conversation_id, sender, body, note, created_at) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`, [staff.accountId, c.id, m.from, body, `Imported from ${source}${m.from === "person" && m.author ? `. Written by ${m.author}` : ""}.`, m.at])).rows[0].id;
        if (m.from === "customer") lastCustomerId = id;
        out.messages++;
      }
      // An imported open ticket does not set off the reply-time warnings for time that passed in the old desk.
      // (The timers mark a warned or missed ticket with its own id, and an escalated one with the customer message it was for.)
      await q.query(`UPDATE conversations SET warned_for = id, missed_for = id, warned_resolve = true, missed_resolve = true, escalated_for = $2 WHERE id = $1`, [c.id, lastCustomerId]);
      for (const tag of t.tags) await q.query(`INSERT INTO conversation_tags (account_id, conversation_id, tag) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`, [staff.accountId, c.id, tag]);
      out.tickets++;
    }
    out.customers = Number((await q.query(`SELECT count(*)::int AS n FROM customers`)).rows[0].n) - customersBefore;
    await auditIn(q, staff.accountId, { kind: "person", userId: staff.userId }, "history_imported", null, { source, tickets: out.tickets, messages: out.messages, notes: out.notes, alreadyThere: out.alreadyThere, problems: parsed.problems.length });
  });
  return out;
}
