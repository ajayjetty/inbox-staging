/**
 * Reports. Every number here is counted from the desk's own records, and every chart says what kind of claim it
 * makes: a plain count, things that move together (not proven cause), or something tested for cause.
 *
 * On "resolved": other desks often count a conversation as resolved when the customer goes quiet. Silence is also
 * what a customer who gave up sounds like. So this file counts three things apart: the customer confirmed it,
 * the customer went quiet, and the customer came back.
 */
import { withAccount, type Q } from "./db";
import { ENV } from "./env";
import { lexemesOf } from "./knowledge";
import { ratingIn } from "./satisfaction";

export type ChartLabel = "counts" | "association" | "causal_tested";
export const LABEL_TEXT: Record<ChartLabel, string> = { counts: "Counts", association: "Moves together, not proven cause", causal_tested: "Tested for cause, see notes" };
export type Chart = { id: string; title: string; label: ChartLabel; note?: string; unit?: string; rows: Array<{ name: string; value: number; detail?: string }> };

/** A chart with no label, or a label that is not one of the three, is refused. There is no default. */
export function assertLabelled(c: Partial<Chart>): Chart {
  if (!c || !c.label || !(c.label in LABEL_TEXT)) throw new Error(`The chart "${c?.title ?? c?.id ?? "?"}" has no label saying what kind of claim it makes, so it is not shown.`);
  if (c.label === "causal_tested" && !c.note) throw new Error(`The chart "${c.title}" says it was tested for cause but has no note saying how.`);
  return c as Chart;
}

/** A customer's closing words that say the problem is solved. Narrow on purpose: "thanks" alone after an answer counts. */
const CONFIRMS = /^\W*(thanks?( you)?( so much| very much| a lot)?|thank you|thx|ty|perfect|great|brilliant|wonderful|that('s| is| has)? (worked|works|fixed( it)?|sorted( it)?|solved( it)?|great|perfect|all)|all (sorted|good|fixed|working)|(it )?works( now)?|got it|sorted|solved|resolved|problem solved|that answers (it|my question))\b[\s\S]{0,60}$/i;
export const confirms = (text: string): boolean => { const t = String(text ?? "").trim(); return t.length <= 120 && CONFIRMS.test(t) && !/\b(but|however|still|not|n't|another|also)\b/i.test(t); };

export type TicketFacts = {
  id: number; channel: string; teamId: number | null; customerId: number | null; status: string; csat: number | null;
  createdAt: Date; firstReplyAt: Date | null; solvedAt: Date | null; aiOnly: boolean; needsPerson: boolean;
  outcome: "open" | "confirmed" | "went_quiet" | "came_back";
};

/** Read every ticket in a period and work out what happened to it. `now` and `comeBackDays` decide "came back" and "went quiet". */
export async function ticketFacts(q: Q, from: Date, to: Date, comeBackDays = 7): Promise<TicketFacts[]> {
  const convs = (await q.query(`SELECT id, channel, team_id, customer_id, status, csat, needs_person, created_at FROM conversations WHERE NOT junk AND merged_into IS NULL AND created_at >= $1 AND created_at < $2 ORDER BY id`, [from, to])).rows;
  if (!convs.length) return [];
  const ids = convs.map((c) => c.id);
  const msgs = (await q.query<{ conversation_id: number; sender: string; body: string; created_at: Date }>(`SELECT conversation_id, sender, body, created_at FROM messages WHERE conversation_id = ANY($1::int[]) AND sender <> 'system' ORDER BY id`, [ids])).rows;
  const solves = (await q.query<{ conversation_id: number; at: Date; to: string }>(`SELECT conversation_id, at, detail->>'to' AS to FROM audit WHERE action = 'status_changed' AND conversation_id = ANY($1::int[]) AND detail->>'to' IN ('solved','closed','open','waiting_us') ORDER BY id`, [ids])).rows;
  return convs.map((c) => {
    const mine = msgs.filter((m) => m.conversation_id === c.id);
    const fromCustomer = mine.filter((m) => m.sender === "customer"), fromPerson = mine.filter((m) => m.sender === "person"), fromAi = mine.filter((m) => m.sender === "ai");
    const createdAt = new Date(fromCustomer[0]?.created_at ?? c.created_at);
    const firstSolve = solves.find((s) => s.conversation_id === c.id && (s.to === "solved" || s.to === "closed"));
    const solvedAt = firstSolve ? new Date(firstSolve.at) : null;
    const lastOurs = [...mine].reverse().find((m) => m.sender === "person" || m.sender === "ai");
    const after = lastOurs ? fromCustomer.filter((m) => new Date(m.created_at) > new Date(lastOurs.created_at)) : [];
    // "Came back": after the ticket was first solved, the customer wrote again within the window with something
    // that was not a rating and not a thank-you.
    const cameBack = !!solvedAt && fromCustomer.some((m) => { const at = new Date(m.created_at).getTime(); return at > solvedAt.getTime() && at <= solvedAt.getTime() + comeBackDays * 86400_000 && ratingIn(m.body) == null && !confirms(m.body); });
    const done = c.status === "solved" || c.status === "closed";
    const aiOnly = fromAi.length > 0 && fromPerson.length === 0;
    const confirmed = (c.csat != null && c.csat >= 4) || (after.length > 0 && confirms(after[after.length - 1].body) && (c.csat == null || c.csat >= 3));
    const outcome: TicketFacts["outcome"] = cameBack ? "came_back" : confirmed && (done || aiOnly) ? "confirmed" : done || (aiOnly && !c.needs_person && after.length === 0) ? "went_quiet" : "open";
    return { id: c.id, channel: c.channel, teamId: c.team_id, customerId: c.customer_id, status: c.status, csat: c.csat, createdAt, firstReplyAt: fromPerson[0] ? new Date(fromPerson[0].created_at) : null, solvedAt, aiOnly, needsPerson: !!c.needs_person, outcome };
  });
}

export type Resolution = { tickets: number; confirmed: number; wentQuiet: number; cameBack: number; open: number; aiOnlyWentQuiet: number; aiOnlyConfirmed: number; unhappy: number; comeBackDays: number };
export function resolutionOf(facts: TicketFacts[], comeBackDays = 7): Resolution {
  const n = (f: (t: TicketFacts) => boolean) => facts.filter(f).length;
  return { tickets: facts.length, confirmed: n((t) => t.outcome === "confirmed"), wentQuiet: n((t) => t.outcome === "went_quiet"), cameBack: n((t) => t.outcome === "came_back"), open: n((t) => t.outcome === "open"),
    aiOnlyWentQuiet: n((t) => t.aiOnly && t.outcome === "went_quiet"), aiOnlyConfirmed: n((t) => t.aiOnly && t.outcome === "confirmed"), unhappy: n((t) => t.csat != null && t.csat <= 2), comeBackDays };
}

const median = (xs: number[]): number | null => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b), m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
/** The value below which nine in ten fall (nearest rank). */
const p90 = (xs: number[]): number | null => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.ceil(0.9 * s.length) - 1)]; };
/** The Monday that starts a date's week, as a date string (UTC). */
export function weekOf(d: Date): string { const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())); x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7)); return x.toISOString().slice(0, 10); }

export type TimeRow = { group: string; tickets: number; replied: number; medianFirstReplyMinutes: number | null; p90FirstReplyMinutes: number | null; solved: number; medianResolveMinutes: number | null; p90ResolveMinutes: number | null };
/** First reply time and time to resolution, grouped. Clock minutes, not business minutes; tickets with no reply or not solved are counted but not timed. */
export function timesBy(facts: TicketFacts[], by: "channel" | "team" | "week", teamNames: Map<number, string> = new Map()): TimeRow[] {
  const key = (t: TicketFacts) => (by === "channel" ? t.channel : by === "team" ? (t.teamId != null ? teamNames.get(t.teamId) ?? `Team ${t.teamId}` : "No team") : weekOf(t.createdAt));
  const groups = new Map<string, TicketFacts[]>();
  for (const t of facts) groups.set(key(t), [...(groups.get(key(t)) ?? []), t]);
  const mins = (a: Date, b: Date) => Math.round((b.getTime() - a.getTime()) / 6000) / 10;
  return [...groups].map(([group, ts]) => {
    const reply = ts.filter((t) => t.firstReplyAt).map((t) => mins(t.createdAt, t.firstReplyAt!)), solve = ts.filter((t) => t.solvedAt).map((t) => mins(t.createdAt, t.solvedAt!));
    return { group, tickets: ts.length, replied: reply.length, medianFirstReplyMinutes: median(reply), p90FirstReplyMinutes: p90(reply), solved: solve.length, medianResolveMinutes: median(solve), p90ResolveMinutes: p90(solve) };
  }).sort((a, b) => a.group.localeCompare(b.group));
}

export type RepeatRow = { customerId: number; month: string; contacts: number };
/**
 * Contacts per customer per month. A contact is a new ticket, or a customer writing again on a ticket that had been
 * solved. A string of messages inside one open ticket is one contact.
 */
export async function repeatContacts(q: Q, from: Date, to: Date): Promise<{ rows: RepeatRow[]; customers: number; repeaters: number; within30Days: number }> {
  const events = await contactEvents(q, from, to);
  const per = new Map<string, number>(), byCustomer = new Map<number, Date[]>();
  for (const e of events) { const k = `${e.customerId}|${e.at.toISOString().slice(0, 7)}`; per.set(k, (per.get(k) ?? 0) + 1); byCustomer.set(e.customerId, [...(byCustomer.get(e.customerId) ?? []), e.at]); }
  let repeaters = 0, within = 0;
  for (const times of byCustomer.values()) { if (times.length > 1) repeaters++; const s = times.map((t) => t.getTime()).sort((a, b) => a - b); if (s.some((t, i) => i > 0 && t - s[i - 1] <= 30 * 86400_000)) within++; }
  return { rows: [...per].map(([k, contacts]) => ({ customerId: Number(k.split("|")[0]), month: k.split("|")[1], contacts })).sort((a, b) => a.customerId - b.customerId || a.month.localeCompare(b.month)), customers: byCustomer.size, repeaters, within30Days: within };
}

async function contactEvents(q: Q, from: Date, to: Date): Promise<Array<{ customerId: number; ticket: number; at: Date; kind: "new" | "returned" }>> {
  const convs = (await q.query(`SELECT id, customer_id FROM conversations WHERE customer_id IS NOT NULL AND NOT junk AND merged_into IS NULL`)).rows;
  if (!convs.length) return [];
  const owner = new Map<number, number>();
  for (const c of convs) owner.set(c.id, c.customer_id);
  // Merged customers count as the person they were merged into.
  const merged = new Map((await q.query<{ id: number; merged_into: number }>(`SELECT id, merged_into FROM customers WHERE merged_into IS NOT NULL`)).rows.map((r) => [r.id, r.merged_into]));
  const msgs = (await q.query<{ conversation_id: number; body: string; created_at: Date }>(`SELECT conversation_id, body, created_at FROM messages WHERE sender = 'customer' AND conversation_id = ANY($1::int[]) ORDER BY id`, [[...owner.keys()]])).rows;
  const solves = (await q.query<{ conversation_id: number; at: Date }>(`SELECT conversation_id, at FROM audit WHERE action = 'status_changed' AND detail->>'to' IN ('solved','closed') AND conversation_id = ANY($1::int[]) ORDER BY id`, [[...owner.keys()]])).rows;
  const out: Array<{ customerId: number; ticket: number; at: Date; kind: "new" | "returned" }> = [], seen = new Set<number>();
  for (const m of msgs) {
    const at = new Date(m.created_at), who = owner.get(m.conversation_id)!, customerId = merged.get(who) ?? who;
    if (!seen.has(m.conversation_id)) { seen.add(m.conversation_id); if (at >= from && at < to) out.push({ customerId, ticket: m.conversation_id, at, kind: "new" }); continue; }
    if (ratingIn(m.body) != null || confirms(m.body)) continue;
    // A return: the last thing before this message, on this ticket, was the ticket being solved.
    const lastSolve = [...solves].reverse().find((s) => s.conversation_id === m.conversation_id && new Date(s.at) < at);
    const prevMsg = [...msgs].reverse().find((x) => x.conversation_id === m.conversation_id && new Date(x.created_at) < at);
    if (lastSolve && (!prevMsg || new Date(prevMsg.created_at) < new Date(lastSolve.at)) && at >= from && at < to) out.push({ customerId, ticket: m.conversation_id, at, kind: "returned" });
  }
  return out;
}

const csv = (v: unknown): string => { const s = v == null ? "" : v instanceof Date ? v.toISOString() : String(v); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
export const EVENT_COLUMNS = ["ticket_id", "customer_id", "channel", "team_id", "event", "at", "value"] as const;

/**
 * The event log in a tidy long shape for analysis tools: one row per event, one event per row. No message text and
 * no names, emails or phone numbers: only ids, times and kinds.
 */
export async function eventExport(q: Q, from: Date, to: Date): Promise<string> {
  const convs = (await q.query(`SELECT id, customer_id, channel, team_id, csat, created_at FROM conversations WHERE NOT junk AND merged_into IS NULL ORDER BY id`)).rows;
  const byId = new Map(convs.map((c) => [c.id, c]));
  const rows: Array<[number, number | null, string, number | null, string, Date, string]> = [];
  const add = (id: number, event: string, at: Date, value = "") => { const c = byId.get(id); if (c && at >= from && at < to) rows.push([id, c.customer_id, c.channel, c.team_id, event, at, value]); };
  const first = new Set<number>();
  for (const m of (await q.query<{ conversation_id: number; sender: string; body: string; created_at: Date; source_article_id: number | null }>(`SELECT conversation_id, sender, body, created_at, source_article_id FROM messages WHERE sender <> 'system' ORDER BY id`)).rows) {
    const at = new Date(m.created_at);
    if (m.sender === "customer") { if (!first.has(m.conversation_id)) { first.add(m.conversation_id); add(m.conversation_id, "created", at); } const r = ratingIn(m.body); add(m.conversation_id, r != null ? "rated" : "customer_message", at, r != null ? String(r) : ""); }
    else if (m.sender === "ai") add(m.conversation_id, m.source_article_id ? "ai_answered" : "ai_did_not_know", at, m.source_article_id ? String(m.source_article_id) : "");
    else if (m.sender === "person") add(m.conversation_id, "person_reply", at);
  }
  for (const a of (await q.query<{ conversation_id: number; at: Date; action: string; detail: Record<string, any> }>(`SELECT conversation_id, at, action, detail FROM audit WHERE conversation_id IS NOT NULL AND action IN ('status_changed','handed_off','escalated','target_missed','assigned','action_done') ORDER BY id`)).rows) {
    const at = new Date(a.at);
    if (a.action === "status_changed") { const to_ = String(a.detail?.to ?? ""); if (to_) add(a.conversation_id, to_ === "solved" || to_ === "closed" ? "solved" : a.detail?.from === "solved" || a.detail?.from === "closed" ? "reopened" : "status", at, to_); }
    else add(a.conversation_id, a.action, at, String(a.detail?.reason ?? a.detail?.target ?? a.detail?.to ?? a.detail?.action ?? ""));
  }
  rows.sort((x, y) => x[5].getTime() - y[5].getTime() || x[0] - y[0]);
  return [EVENT_COLUMNS.join(","), ...rows.map((r) => r.map(csv).join(","))].join("\n") + "\n";
}

export type Topic = { label: string; tickets: number; words: string[]; examples: string[]; ticketIds: number[] };
/**
 * What people write in about, with no labels to start from. Each ticket's first message becomes a bag of word stems;
 * tickets that share their rarer words are grouped. It is word-based and simple: it finds "the helmet returns" and
 * "the late parcels", not subtle themes.
 */
export async function topics(q: Q, from: Date, to: Date, minShare = 0.34): Promise<Topic[]> {
  const first = (await q.query<{ conversation_id: number; body: string }>(`
    SELECT DISTINCT ON (m.conversation_id) m.conversation_id, m.body FROM messages m JOIN conversations c ON c.id = m.conversation_id
    WHERE m.sender = 'customer' AND NOT c.junk AND c.merged_into IS NULL AND c.created_at >= $1 AND c.created_at < $2 ORDER BY m.conversation_id, m.id`, [from, to])).rows;
  if (first.length < 2) return [];
  const lex = await lexemesOf(q, first.map((f) => f.body.slice(0, 2000)));
  const n = first.length, df = new Map<string, number>();
  for (const l of lex) for (const w of new Set(l)) df.set(w, (df.get(w) ?? 0) + 1);
  // Words in more than half the tickets say nothing about a topic; words seen once cannot join two tickets.
  const useful = (w: string) => { const d = df.get(w) ?? 0; return d >= 2 && d <= Math.max(2, n * 0.5) && w.length > 2 && !/^\d+$/.test(w); };
  const vec = lex.map((l) => { const m = new Map<string, number>(); for (const w of new Set(l)) if (useful(w)) m.set(w, Math.log(n / (df.get(w) ?? 1))); return m; });
  const cos = (a: Map<string, number>, b: Map<string, number>) => { let dot = 0, na = 0, nb = 0; for (const [w, x] of a) { na += x * x; const y = b.get(w); if (y) dot += x * y; } for (const y of b.values()) nb += y * y; return na && nb ? dot / Math.sqrt(na * nb) : 0; };
  // Leader clustering: each ticket joins the group it is most like, or starts a new one. Two passes so early tickets settle.
  let centres: Array<Map<string, number>> = [], member: number[] = new Array(n).fill(-1);
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < n; i++) {
      if (!vec[i].size) { member[i] = -1; continue; }
      let best = -1, bestSim = minShare;
      centres.forEach((c, k) => { const s = cos(vec[i], c); if (s > bestSim) { best = k; bestSim = s; } });
      if (best < 0) { centres.push(new Map(vec[i])); best = centres.length - 1; }
      member[i] = best;
    }
    centres = centres.map((_, k) => { const c = new Map<string, number>(); let count = 0; member.forEach((m, i) => { if (m === k) { count++; for (const [w, x] of vec[i]) c.set(w, (c.get(w) ?? 0) + x); } }); for (const [w, x] of c) c.set(w, x / Math.max(1, count)); return c; });
  }
  const out: Topic[] = [];
  centres.forEach((c, k) => {
    const idx = member.map((m, i) => (m === k ? i : -1)).filter((i) => i >= 0);
    if (idx.length < 2) return;
    const words = [...c].sort((a, b) => b[1] * (df.get(b[0]) ?? 1) - a[1] * (df.get(a[0]) ?? 1) || a[0].localeCompare(b[0])).slice(0, 4).map(([w]) => w);
    out.push({ label: words.slice(0, 3).join(", "), tickets: idx.length, words, examples: idx.slice(0, 3).map((i) => first[i].body.replace(/\s+/g, " ").slice(0, 120)), ticketIds: idx.map((i) => first[i].conversation_id) });
  });
  return out.sort((a, b) => b.tickets - a.tickets || a.label.localeCompare(b.label));
}

export type Cost = { calls: number; inputTokens: number; outputTokens: number; cost: number | null };
/** Model use and cost. Cost is only shown when the builder has set their own prices; Inbox ships with none. */
export async function modelCost(q: Q, from: Date, to: Date): Promise<{ total: Cost; byMonth: Array<Cost & { month: string }>; perConversation: Cost & { conversations: number }; byKind: Array<Cost & { kind: string }>; pricesSet: boolean }> {
  const rows = (await q.query<{ conversation_id: number | null; kind: string; input_tokens: number; output_tokens: number; at: Date }>(`SELECT conversation_id, kind, input_tokens, output_tokens, at FROM model_calls WHERE at >= $1 AND at < $2`, [from, to])).rows;
  const pin = ENV.priceInPerMillion, pout = ENV.priceOutPerMillion, pricesSet = pin != null && pout != null;
  const sum = (xs: typeof rows): Cost => { const i = xs.reduce((n, r) => n + r.input_tokens, 0), o = xs.reduce((n, r) => n + r.output_tokens, 0); return { calls: xs.length, inputTokens: i, outputTokens: o, cost: pricesSet ? Math.round(((i * pin! + o * pout!) / 1_000_000) * 10000) / 10000 : null }; };
  const group = <K extends string>(key: (r: (typeof rows)[number]) => K) => { const m = new Map<K, typeof rows>(); for (const r of rows) m.set(key(r), [...(m.get(key(r)) ?? []), r]); return [...m].sort((a, b) => a[0].localeCompare(b[0])); };
  const total = sum(rows), conversations = new Set(rows.filter((r) => r.conversation_id != null).map((r) => r.conversation_id)).size;
  const per = (v: number) => (conversations ? Math.round((v / conversations) * 100) / 100 : 0);
  return { total, pricesSet, byMonth: group((r) => new Date(r.at).toISOString().slice(0, 7)).map(([month, xs]) => ({ month, ...sum(xs) })), byKind: group((r) => r.kind).map(([kind, xs]) => ({ kind, ...sum(xs) })),
    perConversation: { conversations, calls: per(total.calls), inputTokens: per(total.inputTokens), outputTokens: per(total.outputTokens), cost: total.cost != null && conversations ? Math.round((total.cost / conversations) * 10000) / 10000 : null } };
}

/** The dashboard: stat tiles and charts, each chart labelled with the kind of claim it makes. */
export async function dashboard(accountId: number, from: Date, to: Date, comeBackDays = 7) {
  return withAccount(accountId, async (q) => {
    const facts = await ticketFacts(q, from, to, comeBackDays), res = resolutionOf(facts, comeBackDays);
    const teamNames = new Map((await q.query<{ id: number; name: string }>(`SELECT id, name FROM teams`)).rows.map((t) => [t.id, t.name]));
    const repeat = await repeatContacts(q, from, to), cost = await modelCost(q, from, to), found = await topics(q, from, to);
    const byWeek = timesBy(facts, "week"), byChannel = timesBy(facts, "channel"), byTeam = timesBy(facts, "team", teamNames);
    const charts: Chart[] = ([
      { id: "outcomes", title: "What happened to tickets", label: "counts", unit: "tickets", note: `"Came back" means the customer wrote again within ${comeBackDays} days of the ticket being solved. "Went quiet" is not the same as "happy".`,
        rows: [{ name: "Customer confirmed it", value: res.confirmed }, { name: "Went quiet after our answer", value: res.wentQuiet }, { name: "Came back", value: res.cameBack }, { name: "Still open", value: res.open }] },
      { id: "per_week", title: "New tickets per week", label: "counts", unit: "tickets", rows: byWeek.map((w) => ({ name: w.group, value: w.tickets })) },
      { id: "first_reply_channel", title: "Median first reply by channel", label: "counts", unit: "minutes", note: "Clock minutes from the customer's first message to the first reply by a person. Tickets with no reply yet are left out.", rows: byChannel.filter((r) => r.medianFirstReplyMinutes != null).map((r) => ({ name: r.group, value: r.medianFirstReplyMinutes!, detail: `${r.replied} of ${r.tickets} replied; nine in ten within ${r.p90FirstReplyMinutes} minutes` })) },
      { id: "resolve_team", title: "Median time to solve by team", label: "association", unit: "minutes", note: "Teams get different kinds of ticket, so a slower team is not shown to be worse by this chart.", rows: byTeam.filter((r) => r.medianResolveMinutes != null).map((r) => ({ name: r.group, value: r.medianResolveMinutes!, detail: `${r.solved} of ${r.tickets} solved` })) },
      { id: "topics", title: "What people write in about", label: "counts", unit: "tickets", note: "Grouped by shared words in each ticket's first message. Simple and word-based.", rows: found.slice(0, 8).map((t) => ({ name: t.label, value: t.tickets, detail: t.examples[0] })) },
    ] as Array<Partial<Chart>>).map(assertLabelled);
    return { from: from.toISOString(), to: to.toISOString(), resolution: res, repeat: { customers: repeat.customers, repeaters: repeat.repeaters, within30Days: repeat.within30Days }, cost, charts, labels: LABEL_TEXT,
      tables: { byWeek, byChannel, byTeam }, topics: found };
  });
}
