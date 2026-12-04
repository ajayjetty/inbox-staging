/**
 * Teams, routing rules and assignment. When a customer message arrives, the account's rules are read in order. Each
 * rule that matches does what it says: send the ticket to a team, give it to a person, add a tag, set a priority.
 * A rule never takes a ticket away from the person or team that already has it. Every rule that fired is written
 * to the rule log with the reason, so "why did this land here?" always has an answer.
 */
import { withAccount, type Q, type Row } from "./db";
import { auditIn } from "./audit";
import { channelNames } from "./channels";
import { cleanTag, PRIORITIES, teamOf } from "./tickets";
import type { Staff } from "./auth";

export type Conditions = { channel?: string; words?: string[]; tag?: string; emailDomain?: string; nameContains?: string };
type Actions = { teamId?: number; assignTo?: number; addTag?: string; priority?: string };
const person = (s: Staff) => ({ kind: "person" as const, userId: s.userId });

/** The subjects the account's active rules name. The reader is asked which of them a message is about. */
export async function ruleSubjects(accountId: number): Promise<string[]> {
  const rows = (await withAccount(accountId, (q) => q.query<{ conditions: Conditions }>(`SELECT conditions FROM routing_rules WHERE active ORDER BY ord, id`))).rows;
  return [...new Set(rows.flatMap((r) => r.conditions?.words ?? []).map((w) => w.trim()).filter(Boolean))];
}

/** Why a rule matches this message and ticket, in words, or null when it does not. Every condition set must hold. */
export function whyMatches(c: Conditions, ticket: { channel: string; visitor_email?: string | null; visitor_name?: string | null; tags: string[] }, about: string[]): string | null {
  const why: string[] = [];
  if (c.channel) { if (ticket.channel !== c.channel) return null; why.push(`it came by ${c.channel === "web" ? "website chat" : c.channel}`); }
  if (c.words?.length) {
    const hit = c.words.map((w) => w.trim()).find((w) => w && about.includes(w));
    if (!hit) return null;
    why.push(`the message is about "${hit}"`);
  }
  if (c.tag) { if (!ticket.tags.includes(cleanTag(c.tag))) return null; why.push(`it has the tag ${cleanTag(c.tag)}`); }
  if (c.emailDomain) {
    const domain = c.emailDomain.toLowerCase().replace(/^@/, "");
    if (!(ticket.visitor_email ?? "").toLowerCase().endsWith(`@${domain}`)) return null;
    why.push(`the customer's email is at ${domain}`);
  }
  if (c.nameContains) { if (!(ticket.visitor_name ?? "").toLowerCase().includes(c.nameContains.toLowerCase())) return null; why.push(`the customer's name contains "${c.nameContains}"`); }
  // A rule with no condition at all matches everything: a catch-all at the end of the list.
  return why.length ? why.join(" and ") : "it is the rule for everything else";
}

/** Pick who in a team gets the ticket, by the team's method. Null when the method is "none" or the team is empty. */
export async function pickAssignee(q: Q, team: Row): Promise<number | null> {
  const members = (await q.query<{ user_id: number }>(`SELECT user_id FROM team_members WHERE team_id = $1 AND person_is_active(user_id) ORDER BY user_id`, [team.id])).rows.map((r) => r.user_id);
  if (!members.length || team.assign_method === "none") return null;
  if (team.assign_method === "round_robin") {
    // The next member after the one who got the last ticket, going round.
    const next = members.find((id) => id > (team.last_assigned ?? 0)) ?? members[0];
    await q.query(`UPDATE teams SET last_assigned = $2 WHERE id = $1`, [team.id, next]);
    return next;
  }
  // Least busy: fewest tickets that are not solved or closed. A tie goes to the lower id.
  const load = (await q.query<{ assigned_to: number; n: number }>(`SELECT assigned_to, count(*)::int AS n FROM conversations
    WHERE assigned_to = ANY($1::int[]) AND status NOT IN ('solved','closed') AND NOT junk AND merged_into IS NULL GROUP BY assigned_to`, [members])).rows;
  const of = (id: number) => load.find((l) => l.assigned_to === id)?.n ?? 0;
  return [...members].sort((a, b) => of(a) - of(b) || a - b)[0];
}

/**
 * Run the rules for one customer message. `about` is what the reader says it is about, or null when nothing read it.
 * Unread, the rules run only up to the first that needs reading: going on would let a catch-all take a ticket that an
 * earlier rule may have wanted. A person routes it instead.
 */
export async function route(q: Q, accountId: number, conversationId: number, messageId: number | null, about: string[] | null): Promise<number> {
  const rules = (await q.query(`SELECT * FROM routing_rules WHERE active ORDER BY ord, id`)).rows;
  if (!rules.length) return 0;
  let fired = 0;
  for (const rule of rules) {
    const t = (await q.query(`SELECT c.*, ARRAY(SELECT tag FROM conversation_tags x WHERE x.conversation_id = c.id) AS tags FROM conversations c WHERE c.id = $1`, [conversationId])).rows[0];
    if (!t || t.junk) return fired;
    if (about === null && (rule.conditions as Conditions)?.words?.length) return fired;
    const because = whyMatches(rule.conditions as Conditions, t as never, about ?? []);
    if (!because) continue;
    const a = rule.actions as Actions, did: string[] = [];
    if (a.addTag && cleanTag(a.addTag) && !t.tags.includes(cleanTag(a.addTag))) {
      await q.query(`INSERT INTO conversation_tags (account_id, conversation_id, tag) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`, [accountId, conversationId, cleanTag(a.addTag)]);
      did.push(`added the tag ${cleanTag(a.addTag)}`);
    }
    if (a.priority && (PRIORITIES as readonly string[]).includes(a.priority) && PRIORITIES.indexOf(a.priority as never) > PRIORITIES.indexOf(t.priority)) {
      await q.query(`UPDATE conversations SET priority = $2 WHERE id = $1`, [conversationId, a.priority]);
      did.push(`raised the priority to ${a.priority}`);
    }
    if (a.teamId && t.team_id == null) {
      const team = (await q.query(`SELECT * FROM teams WHERE id = $1`, [a.teamId])).rows[0];
      if (team) {
        await q.query(`UPDATE conversations SET team_id = $2 WHERE id = $1`, [conversationId, team.id]);
        did.push(`sent it to the team ${team.name}`);
        if (t.assigned_to == null && !a.assignTo) {
          const who = await pickAssignee(q, team);
          if (who) { await q.query(`UPDATE conversations SET assigned_to = $2 WHERE id = $1`, [conversationId, who]); did.push(`gave it to person ${who} (${team.assign_method === "round_robin" ? "next in turn" : "least busy"})`); }
        }
      }
    }
    if (a.assignTo && t.assigned_to == null) {
      // Someone who has been switched off is not given work: the ticket stays with no one, where the team can see it.
      const given = await q.query(`UPDATE conversations SET assigned_to = $2 WHERE id = $1 AND assigned_to IS NULL AND person_is_active($2) RETURNING id`, [conversationId, a.assignTo]);
      if (given.rows.length) did.push(`gave it to person ${a.assignTo}`);
    }
    if (!did.length) continue;
    fired++;
    await q.query(`INSERT INTO routing_log (account_id, conversation_id, message_id, rule_id, rule_name, because, did) VALUES ($1,$2,$3,$4,$5,$6,$7)`, [accountId, conversationId, messageId, rule.id, rule.name, because, did.join("; ")]);
    await auditIn(q, accountId, { kind: "system" }, "routed", conversationId, { rule: rule.name, because, did });
  }
  return fired;
}

export async function ruleLog(staff: Staff, conversationId: number) {
  return (await withAccount(staff.accountId, (q) => q.query(`SELECT rule_name, because, did, at FROM routing_log WHERE conversation_id = $1 ORDER BY id`, [conversationId]))).rows;
}

export async function listTeams(staff: Staff) {
  return (await withAccount(staff.accountId, (q) => q.query(`SELECT t.id, t.name, t.assign_method, ARRAY(SELECT user_id FROM team_members m WHERE m.team_id = t.id ORDER BY user_id) AS members FROM teams t ORDER BY t.name`))).rows;
}

export async function saveTeam(staff: Staff, input: { id?: number; name?: unknown; assignMethod?: unknown; members?: unknown }): Promise<{ ok: boolean; why?: string; id?: number }> {
  const name = String(input.name ?? "").trim().slice(0, 80);
  if (!name) return { ok: false, why: "A team needs a name." };
  const method = input.assignMethod === "round_robin" || input.assignMethod === "least_busy" ? input.assignMethod : "none";
  const onAccount = new Set((await teamOf(staff.accountId)).map((u) => u.id));
  const members = [...new Set((Array.isArray(input.members) ? input.members : []).map(Number))];
  if (members.some((id) => !onAccount.has(id))) return { ok: false, why: "A team can only hold people on this account." };
  return withAccount(staff.accountId, async (q) => {
    let id = Number(input.id) || 0;
    try {
      if (id) { if (!(await q.query(`UPDATE teams SET name = $2, assign_method = $3 WHERE id = $1 RETURNING id`, [id, name, method])).rows.length) return { ok: false, why: "There is no such team." }; }
      else id = (await q.query<{ id: number }>(`INSERT INTO teams (account_id, name, assign_method) VALUES ($1,$2,$3) RETURNING id`, [staff.accountId, name, method])).rows[0].id;
    } catch (e) { if (/unique/i.test((e as Error).message)) return { ok: false, why: "There is already a team with that name." }; throw e; }
    await q.query(`DELETE FROM team_members WHERE team_id = $1`, [id]);
    for (const u of members) await q.query(`INSERT INTO team_members (account_id, team_id, user_id) VALUES ($1,$2,$3)`, [staff.accountId, id, u]);
    await auditIn(q, staff.accountId, person(staff), "team_saved", null, { teamId: id, name, method, members });
    return { ok: true, id };
  });
}

export async function setTicketTeam(staff: Staff, conversationId: number, teamId: number | null): Promise<{ ok: boolean; why?: string }> {
  return withAccount(staff.accountId, async (q) => {
    if (teamId != null && !(await q.query(`SELECT 1 FROM teams WHERE id = $1`, [teamId])).rows.length) return { ok: false, why: "There is no such team." };
    if (!(await q.query(`UPDATE conversations SET team_id = $2 WHERE id = $1 RETURNING id`, [conversationId, teamId])).rows.length) return { ok: false, why: "There is no such conversation." };
    await q.query(`INSERT INTO routing_log (account_id, conversation_id, rule_name, because, did) VALUES ($1,$2,$3,$4,$5)`, [staff.accountId, conversationId, "By hand", `${staff.name} chose it`, teamId ? `sent it to team ${teamId}` : "took it out of its team"]);
    await auditIn(q, staff.accountId, person(staff), "routed", conversationId, { by: "hand", teamId });
    return { ok: true };
  });
}

export async function listRules(staff: Staff) {
  return (await withAccount(staff.accountId, (q) => q.query(`SELECT id, ord, name, conditions, actions, active FROM routing_rules ORDER BY ord, id`))).rows;
}

export async function saveRule(staff: Staff, input: Record<string, any>): Promise<{ ok: boolean; why?: string; id?: number }> {
  const name = String(input.name ?? "").trim().slice(0, 120);
  if (!name) return { ok: false, why: "A rule needs a name." };
  const c: Conditions = {}, a: Actions = {}, ci = input.conditions ?? {}, ai = input.actions ?? {};
  // A condition that cannot be read is refused, never dropped: without it the rule would take every ticket.
  if (ci.channel) { if (!["web", "email", ...channelNames()].some((n) => n === ci.channel)) return { ok: false, why: "There is no such channel." }; c.channel = ci.channel; }
  if (Array.isArray(ci.words)) { const w = ci.words.map((x: unknown) => String(x).trim().slice(0, 60)).filter(Boolean).slice(0, 30); if (w.length) c.words = w; }
  if (cleanTag(ci.tag)) c.tag = cleanTag(ci.tag);
  if (ci.emailDomain && !/^@?[a-z0-9.-]+\.[a-z]{2,}$/i.test(String(ci.emailDomain).trim())) return { ok: false, why: "That is not an email domain. Give one like example.com." };
  if (ci.emailDomain) c.emailDomain = String(ci.emailDomain).trim().toLowerCase().replace(/^@/, "");
  if (typeof ci.nameContains === "string" && ci.nameContains.trim()) c.nameContains = ci.nameContains.trim().slice(0, 60);
  if (cleanTag(ai.addTag)) a.addTag = cleanTag(ai.addTag);
  if ((PRIORITIES as readonly string[]).includes(ai.priority)) a.priority = ai.priority;
  if (ai.assignTo != null) { if (!(await teamOf(staff.accountId)).some((u) => u.id === Number(ai.assignTo))) return { ok: false, why: "A rule can only give tickets to a person on this account." }; a.assignTo = Number(ai.assignTo); }
  return withAccount(staff.accountId, async (q) => {
    if (ai.teamId != null) { if (!(await q.query(`SELECT 1 FROM teams WHERE id = $1`, [Number(ai.teamId)])).rows.length) return { ok: false, why: "There is no such team." }; a.teamId = Number(ai.teamId); }
    if (!Object.keys(a).length) return { ok: false, why: "A rule needs at least one thing to do." };
    const ord = Number.isFinite(Number(input.ord)) ? Number(input.ord) : 0, active = input.active !== false;
    let id = Number(input.id) || 0;
    if (id) { if (!(await q.query(`UPDATE routing_rules SET ord = $2, name = $3, conditions = $4, actions = $5, active = $6 WHERE id = $1 RETURNING id`, [id, ord, name, JSON.stringify(c), JSON.stringify(a), active])).rows.length) return { ok: false, why: "There is no such rule." }; }
    else id = (await q.query<{ id: number }>(`INSERT INTO routing_rules (account_id, ord, name, conditions, actions, active) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`, [staff.accountId, ord, name, JSON.stringify(c), JSON.stringify(a), active])).rows[0].id;
    await auditIn(q, staff.accountId, person(staff), "routing_rule_saved", null, { ruleId: id, name });
    return { ok: true, id };
  });
}
