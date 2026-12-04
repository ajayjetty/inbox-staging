import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { boot, type Booted } from "./helper";

let t: Booted;
let leo = 0, billing = 0, tech = 0;
beforeAll(async () => {
  t = await boot();
  const { sys } = await import("../src/server/db");
  leo = (await sys((q) => q.query<{ id: number }>(`SELECT id FROM users WHERE email = $1`, [t.DEMO.a.second.email]))).rows[0].id;
});
afterAll(async () => { await t.stop(); });

const post = (path: string, body: unknown) => t.call(t.cookieA, path, body).then((r) => r.body);
const ticket = async (id: number) => (await t.rowsA(`SELECT team_id, assigned_to, priority, ARRAY(SELECT tag FROM conversation_tags x WHERE x.conversation_id = c.id ORDER BY tag) AS tags FROM conversations c WHERE id = $1`, [id]))[0];
const mail = async (from: string, text: string, subject?: string) => (await t.mailIn({ from, text, subject })).body.conversationId as number;
const list = async (query: string) => ((await t.call(t.cookieA, `/api/desk/conversations${query}`)).body.conversations as Array<any>).map((c) => c.id);

describe("teams and queues (task 61)", () => {
  it("makes teams with members from this account only, lists them, and a ticket can be put in a team by hand and filtered by it", async () => {
    billing = (await post("/api/desk/teams", { name: "Billing", members: [t.userA] })).id;
    tech = (await post("/api/desk/teams", { name: "Technical", members: [t.userA, leo, leo] })).id;
    expect((await t.call(t.cookieA, "/api/desk/teams")).body.teams).toEqual([{ id: billing, name: "Billing", assign_method: "none", members: [t.userA] }, { id: tech, name: "Technical", assign_method: "none", members: [t.userA, leo] }]);
    expect((await post("/api/desk/teams", { name: "Billing" })).why).toMatch(/already a team/);
    expect((await post("/api/desk/teams", { name: " " })).ok).toBe(false);
    const { sys } = await import("../src/server/db");
    const outsider = (await sys((q) => q.query<{ id: number }>(`SELECT id FROM users WHERE account_id = $1`, [t.accountB]))).rows[0].id;
    expect((await post("/api/desk/teams", { name: "Mixed", members: [t.userA, outsider] })).ok).toBe(false);

    const id = await mail("q61@example.com", "A question for nobody in particular.");
    expect((await post(`/api/desk/conversations/${id}/team`, { teamId: billing })).ok).toBe(true);
    expect(await list(`?team=${billing}`)).toEqual([id]);
    expect(await list(`?team=${tech}`)).toEqual([]);
    expect(await list("?team=none")).not.toContain(id);
    expect((await post(`/api/desk/conversations/${id}/team`, { teamId: 99999 })).ok).toBe(false);
    expect((await t.call(t.cookieB, "/api/desk/teams")).body.teams).toEqual([]);
    expect((await t.call(t.cookieB, `/api/desk/conversations/${id}/team`, { teamId: billing })).body.ok).toBe(false);
  });
});

describe("routing rules (task 62)", () => {
  it("each kind of condition matches only what it should", async () => {
    const { whyMatches } = await import("../src/server/routing");
    const tk = { channel: "email", visitor_email: "amy@bigco.example", visitor_name: "Amy Stone", tags: ["vip"] };
    expect(whyMatches({ channel: "email" }, tk, [])).toBe("it came by email");
    expect(whyMatches({ channel: "text" }, tk, [])).toBeNull();
    expect(whyMatches({ words: ["invoice", "refund"] }, tk, ["refund"])).toBe('the message is about "refund"');
    expect(whyMatches({ words: ["fund"] }, tk, ["refund"])).toBeNull();
    expect(whyMatches({ words: ["charged twice"] }, tk, ["charged twice"])).toBe('the message is about "charged twice"');
    expect(whyMatches({ tag: "VIP" }, tk, [])).toBe("it has the tag vip");
    expect(whyMatches({ tag: "trade" }, tk, [])).toBeNull();
    expect(whyMatches({ emailDomain: "@bigco.example" }, tk, [])).toBe("the customer's email is at bigco.example");
    expect(whyMatches({ emailDomain: "co.example" }, tk, [])).toBeNull();
    expect(whyMatches({ nameContains: "stone" }, tk, [])).toBe('the customer\'s name contains "stone"');
    expect(whyMatches({ channel: "email", words: ["invoice"] }, tk, ["refund"])).toBeNull();
    expect(whyMatches({ channel: "email", words: ["refund"] }, tk, ["refund"])).toBe('it came by email and the message is about "refund"');
    expect(whyMatches({}, tk, [])).toBe("it is the rule for everything else");
  });

  it("each kind of action does what it says, in rule order, and the rule log says why", async () => {
    expect((await post("/api/desk/routing-rules", { name: "Money words go to Billing", ord: 1, conditions: { words: ["invoice", "refund", "charged"] }, actions: { teamId: billing, addTag: "Money", priority: "high" } })).ok).toBe(true);
    expect((await post("/api/desk/routing-rules", { name: "Trade customers are urgent", ord: 2, conditions: { emailDomain: "bigco.example" }, actions: { priority: "urgent", addTag: "trade" } })).ok).toBe(true);
    expect((await post("/api/desk/routing-rules", { name: "Texts go to Leo", ord: 3, conditions: { channel: "text" }, actions: { assignTo: leo } })).ok).toBe(true);
    expect((await post("/api/desk/routing-rules", { name: "Everything else goes to Technical", ord: 9, conditions: {}, actions: { teamId: tech } })).ok).toBe(true);

    const a = await mail("amy@bigco.example", "I was charged twice on my invoice.");
    expect(await ticket(a)).toEqual({ team_id: billing, assigned_to: null, priority: "urgent", tags: ["money", "trade"] });
    const log = (await t.call(t.cookieA, `/api/desk/conversations/${a}`)).body.ruleLog as Array<any>;
    expect(log.map((l) => [l.rule_name, l.because, l.did])).toEqual([
      ["Money words go to Billing", 'the message is about "invoice"', "added the tag money; raised the priority to high; sent it to the team Billing"],
      ["Trade customers are urgent", "the customer's email is at bigco.example", "added the tag trade; raised the priority to urgent"],
    ]);

    const b = await mail("ben@example.com", "My gears slip under load.");
    expect(await ticket(b)).toEqual({ team_id: tech, assigned_to: null, priority: "normal", tags: [] });

    await t.textIn({ From: "+12025550131", Body: "Is my bike ready?" });
    const c = (await t.rowsA(`SELECT id FROM conversations WHERE visitor_key = '+12025550131'`))[0].id;
    expect(await ticket(c)).toMatchObject({ assigned_to: leo, team_id: tech });
  });

  it("a rule never takes a ticket from the team or person that has it, and never lowers a priority", async () => {
    const id = await mail("cara@example.com", "My gears slip.");
    await post(`/api/desk/conversations/${id}/assign`, { userId: t.userA });
    await post(`/api/desk/conversations/${id}/priority`, { priority: "urgent" });
    await t.mailIn({ from: "cara@example.com", text: "Also I need a refund on the invoice." });
    expect(await ticket(id)).toEqual({ team_id: tech, assigned_to: t.userA, priority: "urgent", tags: ["money"] });
  });

  it("an inactive rule does nothing, a junk ticket is not routed, and rules stay inside the account", async () => {
    const rules = (await t.call(t.cookieA, "/api/desk/routing-rules")).body.rules as Array<any>;
    const catchAll = rules.find((r) => r.name.startsWith("Everything else"));
    await post("/api/desk/routing-rules", { ...catchAll, active: false });
    const id = await mail("dan@example.com", "Just saying hello.");
    expect((await ticket(id)).team_id).toBeNull();
    await post(`/api/desk/conversations/${id}/junk`, {});
    await t.mailIn({ from: "dan@example.com", text: "refund refund refund" });
    expect(await ticket(id)).toMatchObject({ team_id: null, tags: [] });
    await post("/api/desk/routing-rules", { ...catchAll, active: true });
    expect((await t.call(t.cookieB, "/api/desk/routing-rules")).body.rules).toEqual([]);
    const other = (await t.mailIn({ to: (await import("../src/server/emailAddress")).inboxAddressFor({ id: t.accountB, name: t.DEMO.b.name }), from: "eve@example.com", text: "refund on my invoice" })).body.conversationId;
    expect((await t.rowsB(`SELECT team_id FROM conversations WHERE id = $1`, [other]))[0].team_id).toBeNull();
  });

  it("refuses a rule with no name, nothing to do, a team that does not exist, or a person from another account", async () => {
    const { sys } = await import("../src/server/db");
    const outsider = (await sys((q) => q.query<{ id: number }>(`SELECT id FROM users WHERE account_id = $1`, [t.accountB]))).rows[0].id;
    expect((await post("/api/desk/routing-rules", { name: "", actions: { addTag: "x" } })).ok).toBe(false);
    expect((await post("/api/desk/routing-rules", { name: "Nothing", conditions: { channel: "email" }, actions: {} })).why).toMatch(/at least one thing/);
    expect((await post("/api/desk/routing-rules", { name: "Ghost team", actions: { teamId: 99999 } })).ok).toBe(false);
    expect((await post("/api/desk/routing-rules", { name: "Outsider", actions: { assignTo: outsider } })).ok).toBe(false);
  });
});

describe("round-robin and least-busy assignment (task 63)", () => {
  it("round robin gives tickets to the members in turn", async () => {
    const team = (await post("/api/desk/teams", { name: "Sales", assignMethod: "round_robin", members: [t.userA, leo] })).id;
    await post("/api/desk/routing-rules", { name: "Trailers to Sales", ord: 0, conditions: { words: ["trailer"] }, actions: { teamId: team } });
    const got: number[] = [];
    for (let i = 0; i < 5; i++) got.push((await ticket(await mail(`rr${i}@example.com`, "Do you sell a trailer?"))).assigned_to);
    expect(got).toEqual([t.userA, leo, t.userA, leo, t.userA]);
    const log = (await t.rowsA(`SELECT did FROM routing_log WHERE rule_name = 'Trailers to Sales' ORDER BY id LIMIT 1`))[0].did;
    expect(log).toBe(`sent it to the team Sales; gave it to person ${t.userA} (next in turn)`);
  });

  it("least busy gives the ticket to the member with the fewest unsolved tickets, and solved tickets do not count", async () => {
    const team = (await post("/api/desk/teams", { name: "Workshop", assignMethod: "least_busy", members: [t.userA, leo] })).id;
    await post("/api/desk/routing-rules", { name: "Punctures to Workshop", ord: 0, conditions: { words: ["puncture"] }, actions: { teamId: team } });
    const load = async (u: number) => (await t.rowsA(`SELECT count(*)::int n FROM conversations WHERE assigned_to = $1 AND status NOT IN ('solved','closed') AND NOT junk`, [u]))[0].n as number;
    const [a, b] = [await load(t.userA), await load(leo)];
    const less = a <= b ? t.userA : leo, more = less === t.userA ? leo : t.userA;
    const first = await mail("lb1@example.com", "I have a puncture.");
    expect((await ticket(first)).assigned_to).toBe(less);
    // Solve everything the busier person has: now they are the least busy.
    await t.rowsA(`UPDATE conversations SET status = 'solved' WHERE assigned_to = $1`, [more]);
    expect((await ticket(await mail("lb2@example.com", "Another puncture."))).assigned_to).toBe(more);
  });

  it("least busy: solved, closed and junk tickets are not work", async () => {
    const { pickAssignee } = await import("../src/server/routing");
    const { withAccount } = await import("../src/server/db");
    const team = (await post("/api/desk/teams", { name: "Load check", assignMethod: "least_busy", members: [t.userA, leo] })).id;
    const pick = () => withAccount(t.accountA, (q) => pickAssignee(q, { id: team, assign_method: "least_busy" } as never));
    await t.rowsA(`UPDATE conversations SET assigned_to = NULL RETURNING id`);
    const ids: number[] = [];
    for (let i = 0; i < 4; i++) ids.push(await mail(`load${i}@example.com`, "My gears slip."));
    await t.rowsA(`UPDATE conversations SET assigned_to = NULL RETURNING id`);
    // Maya holds three that are not work, Leo one that is: Maya is the less busy.
    await t.rowsA(`UPDATE conversations SET assigned_to = $1, status = 'solved' WHERE id = $2 RETURNING id`, [t.userA, ids[0]]);
    await t.rowsA(`UPDATE conversations SET assigned_to = $1, status = 'closed' WHERE id = $2 RETURNING id`, [t.userA, ids[1]]);
    await t.rowsA(`UPDATE conversations SET assigned_to = $1, junk = true WHERE id = $2 RETURNING id`, [t.userA, ids[2]]);
    await t.rowsA(`UPDATE conversations SET assigned_to = $1, status = 'open' WHERE id = $2 RETURNING id`, [leo, ids[3]]);
    expect(await pick()).toBe(t.userA);
  });

  it("a team with no method, or with no members, assigns nobody", async () => {
    const { pickAssignee } = await import("../src/server/routing");
    const { withAccount } = await import("../src/server/db");
    const empty = (await post("/api/desk/teams", { name: "Empty", assignMethod: "round_robin", members: [] })).id;
    expect(await withAccount(t.accountA, async (q) => pickAssignee(q, (await q.query(`SELECT * FROM teams WHERE id = $1`, [empty])).rows[0]))).toBeNull();
    expect(await withAccount(t.accountA, async (q) => pickAssignee(q, (await q.query(`SELECT * FROM teams WHERE id = $1`, [billing])).rows[0]))).toBeNull();
  });
});

describe("the rule log (task 72)", () => {
  it("records a move made by hand with who made it, keeps every entry in order, and is closed to other accounts", async () => {
    const id = await mail("log@example.com", "I need a refund.");
    await post(`/api/desk/conversations/${id}/team`, { teamId: tech });
    const log = (await t.call(t.cookieA, `/api/desk/conversations/${id}`)).body.ruleLog as Array<any>;
    expect(log.map((l) => l.rule_name)).toEqual(["Money words go to Billing", "By hand"]);
    expect(log[1]).toMatchObject({ because: "Maya chose it", did: `sent it to team ${tech}` });
    expect((await t.rowsB(`SELECT 1 FROM routing_log`)).length).toBe(0);
    expect((await t.rowsA(`SELECT 1 FROM audit WHERE conversation_id = $1 AND action = 'routed'`, [id])).length).toBe(2);
  });

  it("a ticket no rule touched has an empty log", async () => {
    const rules = (await t.call(t.cookieA, "/api/desk/routing-rules")).body.rules as Array<any>;
    for (const r of rules) await post("/api/desk/routing-rules", { ...r, active: false });
    const id = await mail("nolog@example.com", "I need a refund.");
    expect((await t.call(t.cookieA, `/api/desk/conversations/${id}`)).body.ruleLog).toEqual([]);
  });
});

describe("desk settings", () => {
  it("saves a time zone, hours, holidays and targets, tidies bad values, and keeps them inside the account", async () => {
    const saved = await post("/api/desk/settings", { timezone: "America/New_York", hours: { mon: [["09:00", "17:00"], ["x", "y"]] }, holidays: ["2027-01-01", "tomorrow"], firstReplyMinutes: 60, resolveMinutes: -5, warnFraction: 3, escalateAfterMinutes: "120", askSatisfaction: true });
    expect(saved).toMatchObject({ ok: true, timezone: "America/New_York", hours: { mon: [["09:00", "17:00"]] }, holidays: ["2027-01-01"], firstReplyMinutes: 60, resolveMinutes: null, warnFraction: 0.8, escalateAfterMinutes: 120, askSatisfaction: true });
    expect(await post("/api/desk/settings", { timezone: "Mars/Olympus" })).toMatchObject({ ok: false, why: expect.stringMatching(/not a time zone/) });
    expect((await t.call(t.cookieB, "/api/desk/settings")).body).toMatchObject({ timezone: "UTC", hours: null, firstReplyMinutes: null });
  });
});

describe("people who were switched off, and conditions that cannot be read", () => {
  it("a switched-off person is given no ticket: not in turn, not as least busy, not by a rule that names them, not by hand", async () => {
    const add = async (n: string) => (await post("/api/desk/people", { email: `${n}@harborbikes.example`, name: n, role: "agent", password: "made-up-pass-off" })).id as number;
    const off = await add("offline"), on = await add("online");
    await t.rowsA(`UPDATE routing_rules SET active = false`);
    const given = async (from: string) => { const id = (await t.mailIn({ from, text: "Hello" })).body.conversationId; return (await t.rowsA(`SELECT assigned_to FROM conversations WHERE id = $1`, [id]))[0].assigned_to; };
    const teams: number[] = [];
    for (const assignMethod of ["round_robin", "least_busy"]) teams.push((await post("/api/desk/teams", { name: `Off ${assignMethod}`, assignMethod, members: [off, on] })).id);
    await post(`/api/desk/people/${off}`, { active: false });
    for (const teamId of teams) {
      const rule = (await post("/api/desk/routing-rules", { name: "to the team", conditions: {}, actions: { teamId } })).id;
      expect([await given(`off-a${teamId}@example.com`), await given(`off-b${teamId}@example.com`)]).toEqual([on, on]);
      await t.rowsA(`UPDATE routing_rules SET active = false WHERE id = $1`, [rule]);
    }
    await post("/api/desk/routing-rules", { name: "to them by name", conditions: {}, actions: { assignTo: off } });
    expect(await given("off-named@example.com")).toBeNull();
    const id = (await t.mailIn({ from: "off-hand@example.com", text: "Hello" })).body.conversationId;
    expect((await post(`/api/desk/conversations/${id}/assign`, { userId: off })).why).toMatch(/switched off/);
    expect((await post(`/api/desk/conversations/${id}/assign`, { userId: on })).ok).toBe(true);
    // The one question routing may ask about people is answered for its own account only.
    expect((await t.rowsA(`SELECT person_is_active($1) AS a`, [on]))[0].a).toBe(true);
    expect((await t.rowsB(`SELECT person_is_active($1) AS a`, [on]))[0].a).toBe(false);
  });

  it("a rule with a channel or email domain that cannot be read is refused, not saved as a rule for everything", async () => {
    const save = (conditions: unknown) => post("/api/desk/routing-rules", { name: "narrow", conditions, actions: { addTag: "x" } });
    expect((await save({ channel: "carrier-pigeon" })).why).toMatch(/no such channel/);
    expect((await save({ emailDomain: "example" })).why).toMatch(/not an email domain/);
    const ok = await save({ channel: "whatsapp", emailDomain: "@Example.com" });
    expect((await t.rowsA(`SELECT conditions FROM routing_rules WHERE id = $1`, [ok.id]))[0].conditions).toEqual({ channel: "whatsapp", emailDomain: "example.com" });
  });
});
