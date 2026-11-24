import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { agreementReply, boot, type Booted } from "./helper";

let t: Booted;
beforeAll(async () => { t = await boot(); });
afterAll(async () => { await t.stop(); });

const post = (path: string, body: unknown, cookie = t.cookieA) => t.call(cookie, path, body).then((r) => r.body);
const FEB = "from=2027-02-01&to=2027-03-01";
const d = (day: number, hhmm = "09:00") => `2027-02-${String(day).padStart(2, "0")}T${hhmm}:00Z`;
/** Put a ticket's history at made-up times: its messages in order, then each time it was solved or reopened. */
async function stamp(conv: number, messages: string[], statusChanges: string[] = []) {
  const ids = (await t.rowsA<{ id: number }>(`SELECT id FROM messages WHERE conversation_id = $1 AND sender <> 'system' ORDER BY id`, [conv])).map((r) => r.id);
  expect(ids.length, `ticket ${conv} has ${ids.length} messages, ${messages.length} times given`).toBe(messages.length);
  for (let i = 0; i < ids.length; i++) await t.rowsA(`UPDATE messages SET created_at = $2 WHERE id = $1`, [ids[i], messages[i]]);
  await t.rowsA(`UPDATE conversations SET created_at = $2, last_message_at = $3 WHERE id = $1`, [conv, messages[0], messages[messages.length - 1]]);
  const changes = (await t.rowsA<{ id: number }>(`SELECT id FROM audit WHERE conversation_id = $1 AND action = 'status_changed' ORDER BY id`, [conv])).map((r) => r.id);
  expect(changes.length, `ticket ${conv} status changes`).toBe(statusChanges.length);
  for (let i = 0; i < changes.length; i++) await t.rowsA(`UPDATE audit SET at = $2 WHERE id = $1`, [changes[i], statusChanges[i]]);
}
const mail = async (from: string, text = "Can I return an unused item?") => (await t.mailIn({ from, text })).body.conversationId as number;
const reply = (conv: number, body = "Yes, within 30 days.") => post(`/api/desk/conversations/${conv}/reply`, { body });
const solve = (conv: number) => post(`/api/desk/conversations/${conv}/status`, { status: "solved" });
const chat = async (v: string, message: string) => { t.limiters.chat.reset(); await t.pub("/api/public/chat", { key: "demo-harbor-bikes", visitorKey: v, message }); return (await t.rowsA(`SELECT id FROM conversations WHERE visitor_key = $1`, [v]))[0].id as number; };

const ids: Record<string, number> = {};
describe("honest resolution counts (task 125)", () => {
  it("counts confirmed, went quiet, came back and open apart, on made-up tickets with a known answer", async () => {
    ids.confirmed = await mail("rep-confirmed@example.com"); await reply(ids.confirmed); await t.mailIn({ from: "rep-confirmed@example.com", text: "Thanks, that worked!" }); await solve(ids.confirmed);
    await stamp(ids.confirmed, [d(1), d(1, "09:20"), d(1, "11:00")], [d(1, "12:00")]);
    ids.quiet = await mail("rep-quiet@example.com"); await reply(ids.quiet); await solve(ids.quiet);
    await stamp(ids.quiet, [d(2), d(2, "10:00")], [d(2, "10:05")]);
    ids.back = await mail("rep-back@example.com"); await reply(ids.back); await solve(ids.back); await t.mailIn({ from: "rep-back@example.com", text: "It is still not right, the same problem again." });
    await stamp(ids.back, [d(3), d(3, "09:30"), d(8)], [d(3, "09:40")]);
    ids.late = await mail("rep-late@example.com"); await reply(ids.late); await solve(ids.late); await t.mailIn({ from: "rep-late@example.com", text: "A different question, three weeks on." });
    await stamp(ids.late, [d(4), d(4, "09:30"), d(25)], [d(4, "09:40")]);
    ids.open = await mail("rep-open@example.com");
    await stamp(ids.open, [d(5)]);
    ids.aiQuiet = await chat("visitor-rep-0001", "What are your opening hours?");
    await stamp(ids.aiQuiet, [d(6), d(6, "09:00")]);
    ids.aiThanks = await chat("visitor-rep-0002", "What are your opening hours?"); await chat("visitor-rep-0002", "Perfect, thank you");
    // The thank-you is also answered by the chat ("I do not know"), which is a hand-off; the visitor's thanks still stands.
    const n = (await t.rowsA(`SELECT count(*)::int n FROM messages WHERE conversation_id = $1 AND sender <> 'system'`, [ids.aiThanks]))[0].n as number;
    await stamp(ids.aiThanks, Array.from({ length: n }, (_, i) => d(7, `09:0${i}`)));
    ids.rated5 = await mail("rep-rated5@example.com"); await reply(ids.rated5); await solve(ids.rated5); await t.rowsA(`UPDATE conversations SET csat = 5 WHERE id = $1`, [ids.rated5]);
    await stamp(ids.rated5, [d(9), d(9, "09:10")], [d(9, "09:15")]);
    ids.rated1 = await mail("rep-rated1@example.com"); await reply(ids.rated1); await solve(ids.rated1); await t.rowsA(`UPDATE conversations SET csat = 1 WHERE id = $1`, [ids.rated1]);
    await stamp(ids.rated1, [d(10), d(10, "09:10")], [d(10, "09:15")]);

    const { withAccount } = await import("../src/server/db");
    const { ticketFacts } = await import("../src/server/analytics");
    const facts = await withAccount(t.accountA, (q) => ticketFacts(q, new Date("2027-02-01"), new Date("2027-03-01"), 7));
    const outcome = (k: string) => facts.find((f) => f.id === ids[k])!.outcome;
    expect(Object.fromEntries(Object.keys(ids).map((k) => [k, outcome(k)]))).toEqual({ confirmed: "confirmed", quiet: "went_quiet", back: "came_back", late: "open", open: "open", aiQuiet: "went_quiet", aiThanks: "confirmed", rated5: "confirmed", rated1: "went_quiet" });
    const res = (await t.call(t.cookieA, `/api/desk/reports?${FEB}`)).body.resolution;
    expect(res).toEqual({ tickets: 9, confirmed: 3, wentQuiet: 3, cameBack: 1, open: 2, aiOnlyWentQuiet: 1, aiOnlyConfirmed: 1, unhappy: 1, comeBackDays: 7 });
  });

  it("the window for 'came back' is the reader's to set, and another account's report has none of these tickets", async () => {
    const wide = (await t.call(t.cookieA, `/api/desk/reports?${FEB}&comeBackDays=30`)).body.resolution;
    expect(wide).toMatchObject({ cameBack: 2, open: 1, comeBackDays: 30 });
    expect((await t.call(t.cookieA, `/api/desk/reports?${FEB}&comeBackDays=2`)).body.resolution).toMatchObject({ cameBack: 0 });
    expect((await t.call(t.cookieB, `/api/desk/reports?${FEB}`)).body.resolution.tickets).toBe(0);
    expect((await t.call(t.cookieA, "/api/desk/reports?from=2027-03-01&to=2027-02-01")).status).toBe(400);
  });

  it("knows a closing thank-you from a message that only starts politely", async () => {
    const { confirms } = await import("../src/server/analytics");
    for (const yes of ["Thanks!", "thank you so much", "Perfect, thank you", "That worked", "that's sorted it, cheers", "All good now", "Got it", "Great, thanks Maya", "works now"]) expect(confirms(yes), yes).toBe(true);
    for (const no of ["Thanks, but it is still broken", "Thank you. Also, do you ship parts?", "Great, however the wheel is not true", "It does not work", "Thanks for nothing, this is not fixed", "When do you open?", "", "Thanks. I have another question about my order and the warranty on the frame, which I bought from you last spring and have barely used"]) expect(confirms(no), no).toBe(false);
  });
});

describe("first reply time and time to resolution (task 126)", () => {
  it("gives the middle value and the nine-in-ten value by channel, by team and by week, and counts tickets with no reply without timing them", async () => {
    const byChannel = (await t.call(t.cookieA, `/api/desk/reports/times?${FEB}&by=channel`)).body.rows as Array<any>;
    const email = byChannel.find((r) => r.group === "email");
    // Email first replies in minutes: 20, 60, 30, 30, 10, 10. Sorted: 10, 10, 20, 30, 30, 60.
    expect(email).toMatchObject({ tickets: 7, replied: 6, medianFirstReplyMinutes: 25, p90FirstReplyMinutes: 60, solved: 6 });
    // Minutes to solve: 180, 65, 40, 40, 15, 15. Sorted: 15, 15, 40, 40, 65, 180.
    expect(email).toMatchObject({ medianResolveMinutes: 40, p90ResolveMinutes: 180 });
    expect(byChannel.find((r) => r.group === "web")).toMatchObject({ tickets: 2, replied: 0, medianFirstReplyMinutes: null, solved: 0, medianResolveMinutes: null });
    const byWeek = (await t.call(t.cookieA, `/api/desk/reports/times?${FEB}&by=week`)).body.rows as Array<any>;
    expect(byWeek.map((r) => [r.group, r.tickets])).toEqual([["2027-02-01", 7], ["2027-02-08", 2]]);
    const team = (await post("/api/desk/teams", { name: "Returns", members: [t.userA] })).id;
    await post(`/api/desk/conversations/${ids.quiet}/team`, { teamId: team });
    const byTeam = (await t.call(t.cookieA, `/api/desk/reports/times?${FEB}&by=team`)).body.rows as Array<any>;
    expect(byTeam.map((r) => [r.group, r.tickets])).toEqual([["No team", 8], ["Returns", 1]]);
    expect(byTeam.find((r) => r.group === "Returns")).toMatchObject({ medianFirstReplyMinutes: 60, medianResolveMinutes: 65 });
  });

  it("weeks start on Monday", async () => {
    const { weekOf } = await import("../src/server/analytics");
    expect(weekOf(new Date("2027-02-07T23:59:00Z"))).toBe("2027-02-01"); expect(weekOf(new Date("2027-02-08T00:00:00Z"))).toBe("2027-02-08"); expect(weekOf(new Date("2027-01-01T12:00:00Z"))).toBe("2026-12-28");
  });
});

describe("repeat contacts per customer over time (task 127)", () => {
  it("a new ticket is a contact, a return to a solved ticket is a contact, and messages inside one open ticket are one contact", async () => {
    const got = (await t.call(t.cookieA, `/api/desk/reports/repeat-contacts?${FEB}`)).body;
    const cid = async (email: string) => (await t.rowsA(`SELECT id FROM customers WHERE email = $1`, [email]))[0].id as number;
    const rows = got.rows as Array<{ customerId: number; month: string; contacts: number }>;
    const byEmail = async (email: string) => { const id = await cid(email); return rows.find((r) => r.customerId === id && r.month === "2027-02")?.contacts ?? 0; };
    expect(await byEmail("rep-confirmed@example.com")).toBe(1);   // the thank-you is not a second contact
    expect(await byEmail("rep-quiet@example.com")).toBe(1);
    expect(await byEmail("rep-back@example.com")).toBe(2);        // came back after it was solved
    expect(await byEmail("rep-late@example.com")).toBe(2);
    expect(await byEmail("rep-open@example.com")).toBe(1);
    expect(got).toMatchObject({ repeaters: 2, within30Days: 2 });
  });

  it("merged customers count as one person, and a rating is not a contact", async () => {
    await t.textIn({ From: "+12025550190", Body: "Texting about the same return" });
    const text = (await t.rowsA(`SELECT id FROM conversations WHERE visitor_key = '+12025550190'`))[0].id;
    await stamp(text, [d(12)]);
    const phone = (await t.rowsA(`SELECT id FROM customers WHERE phone = '+12025550190'`))[0].id, email = (await t.rowsA(`SELECT id FROM customers WHERE email = 'rep-quiet@example.com'`))[0].id;
    await post(`/api/desk/customers/${phone}/merge`, { into: email });
    const rows = (await t.call(t.cookieA, `/api/desk/reports/repeat-contacts?${FEB}`)).body.rows as Array<any>;
    expect(rows.find((r) => r.customerId === email && r.month === "2027-02").contacts).toBe(2);
    expect(rows.some((r) => r.customerId === phone)).toBe(false);
  });
});

describe("export of the event log in a tidy long shape (task 128)", () => {
  it("one row per event with fixed columns, in time order, with ids and times only", async () => {
    const res = await fetch(`${t.base}/api/desk/export/events.csv?${FEB}`, { headers: { cookie: t.cookieA } });
    expect(res.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    const lines = (await res.text()).trim().split("\n");
    expect(lines[0]).toBe("ticket_id,customer_id,channel,team_id,event,at,value");
    const rows = lines.slice(1).map((l) => l.split(","));
    expect(rows.every((r) => r.length === 7)).toBe(true);
    const of = (id: number) => rows.filter((r) => Number(r[0]) === id).map((r) => `${r[4]}@${r[5].slice(8, 16)}${r[6] ? `=${r[6]}` : ""}`);
    expect(of(ids.back)).toEqual(["created@03T09:00", "customer_message@03T09:00", "person_reply@03T09:30", "solved@03T09:40=solved", "customer_message@08T09:00"]);
    expect(of(ids.aiQuiet).slice(0, 3)).toEqual(["created@06T09:00", "customer_message@06T09:00", expect.stringMatching(/^ai_answered@06T09:00=\d+$/)]);
    const times = rows.map((r) => r[5]);
    expect([...times].sort()).toEqual(times);
    const whole = lines.join("\n");
    expect(whole).not.toMatch(/@example\.com|\+1202|return an unused|Thanks/i);
    expect((await fetch(`${t.base}/api/desk/export/events.csv?${FEB}`)).status).toBe(401);
    const other = (await (await fetch(`${t.base}/api/desk/export/events.csv?${FEB}`, { headers: { cookie: t.cookieB } })).text()).trim().split("\n");
    expect(other).toEqual(["ticket_id,customer_id,channel,team_id,event,at,value"]);
  });
});

describe("topics people write about (task 133)", () => {
  it("finds topics planted in made-up tickets, and leaves one-off messages out", async () => {
    const plant: Array<[string, string]> = [
      ["My derailleur keeps skipping gears under load", "t1"], ["The derailleur is skipping gears again after the service", "t2"], ["Gears skipping, derailleur needs adjusting", "t3"], ["Skipping gears on the rear derailleur", "t4"],
      ["The parcel has not arrived, tracking shows no movement", "t5"], ["Tracking says my parcel is stuck, it has not arrived", "t6"], ["Parcel not arrived yet and the tracking page is empty", "t7"],
      ["Do you offer a student discount on helmets?", "t8"], ["Is there a student discount for helmets this term?", "t9"],
      ["Can you engrave a name on a bell?", "t10"],
    ];
    for (const [text, tag] of plant) { const c = await mail(`topic-${tag}@example.com`, text); await stamp(c, [`2027-04-${String(Number(tag.slice(1)) + 1).padStart(2, "0")}T09:00:00Z`]); }
    const { withAccount } = await import("../src/server/db");
    const { topics } = await import("../src/server/analytics");
    const found = await withAccount(t.accountA, (q) => topics(q, new Date("2027-04-01"), new Date("2027-05-01")));
    expect(found.map((x) => x.tickets)).toEqual([4, 3, 2]);
    expect(found[0].words).toEqual(expect.arrayContaining(["derailleur", "skip", "gear"]));
    expect(found[1].words).toEqual(expect.arrayContaining(["parcel", "track", "arriv"]));
    expect(found[2].words).toEqual(expect.arrayContaining(["student", "discount"]));
    expect(found.flatMap((x) => x.examples).join(" ")).not.toMatch(/engrave/);
    const chart = ((await t.call(t.cookieA, "/api/desk/reports?from=2027-04-01&to=2027-05-01")).body.charts as Array<any>).find((c) => c.id === "topics");
    expect(chart.rows.map((r: any) => r.value)).toEqual([4, 3, 2]);
  });
});

describe("every chart says what kind of claim it makes (task 134)", () => {
  it("every chart on the dashboard carries one of the three labels, and a comparison between teams is not labelled as a plain count", async () => {
    const got = (await t.call(t.cookieA, `/api/desk/reports?${FEB}`)).body;
    expect(got.labels).toEqual({ counts: "Counts", association: "Moves together, not proven cause", causal_tested: "Tested for cause, see notes" });
    expect(got.charts.length).toBeGreaterThanOrEqual(5);
    for (const c of got.charts) expect(Object.keys(got.labels), c.title).toContain(c.label);
    expect(got.charts.find((c: any) => c.id === "resolve_team")).toMatchObject({ label: "association" });
    expect(got.charts.find((c: any) => c.id === "outcomes").note).toMatch(/"Went quiet" is not the same as "happy"/);
  });

  it("a chart with no label, an unknown label, or 'tested for cause' with no note of how, is refused on the server and in the page", async () => {
    const { assertLabelled } = await import("../src/server/analytics");
    const base = { id: "x", title: "Churn by plan", rows: [{ name: "a", value: 1 }] };
    expect(() => assertLabelled(base as never)).toThrow(/has no label saying what kind of claim it makes/);
    expect(() => assertLabelled({ ...base, label: "proven" } as never)).toThrow();
    expect(() => assertLabelled({ ...base, label: "causal_tested" })).toThrow(/no note saying how/);
    expect(assertLabelled({ ...base, label: "causal_tested", note: "Refuted with a placebo treatment and a random common cause." }).label).toBe("causal_tested");
    const { renderChart } = await import("../public/chart.js");
    const labels = { counts: "Counts", association: "Moves together, not proven cause", causal_tested: "Tested for cause, see notes" };
    expect(() => renderChart(base, labels)).toThrow(/no label/);
    expect(() => renderChart({ ...base, label: "vibes" }, labels)).toThrow(/no label/);
    const html = renderChart({ ...base, label: "association", unit: "minutes", note: "A note" }, labels);
    expect(html).toContain("Moves together, not proven cause"); expect(html).toContain("Churn by plan");
    expect(renderChart({ ...base, title: "<img src=x onerror=alert(1)>", label: "counts", rows: [{ name: "<b>x</b>", value: 2 }] }, labels)).not.toMatch(/<img|<b>/);
  });
});

describe("model cost per conversation and per month, from recorded token counts (task 136)", () => {
  it("records the size of each model call against its ticket, and shows token counts only until the builder sets prices", async () => {
    const { setModelFetchForTests } = await import("../src/server/model");
    process.env.ANTHROPIC_API_KEY = "made-up-key-for-a-fake-server";
    setModelFetchForTests((async (_u: any, init: any) => { const sys = JSON.parse(init.body).system as string; const text = agreementReply(JSON.parse(init.body)) ?? (sys.includes("You sort customer service tickets") ? "{}" : "You can return an unused item within 30 days with the receipt."); return new Response(JSON.stringify({ content: [{ type: "text", text }], usage: { input_tokens: 1000, output_tokens: 200 } }), { status: 200 }); }) as typeof fetch);
    let a = 0, b = 0;
    try { a = await mail("cost-a@example.com"); b = await mail("cost-b@example.com"); await t.mailIn({ from: "cost-b@example.com", text: "And can I return an unused helmet with the receipt?" }); await post(`/api/desk/conversations/${a}/summary`, {}); }
    finally { delete process.env.ANTHROPIC_API_KEY; setModelFetchForTests(null); }
    const calls = await t.rowsA(`SELECT conversation_id, kind, input_tokens, output_tokens FROM model_calls ORDER BY id`);
    expect(calls.map((c) => [c.conversation_id, c.kind])).toEqual([[a, "suggestion"], [a, "draft"], [a, "check"], [b, "suggestion"], [b, "draft"], [b, "check"], [b, "suggestion"], [b, "draft"], [b, "check"], [a, "summary"]]);
    const now = new Date(), q = `from=${new Date(now.getTime() - 86400_000).toISOString()}&to=${new Date(now.getTime() + 86400_000).toISOString()}`;
    const cost = (await t.call(t.cookieA, `/api/desk/reports?${q}`)).body.cost;
    expect(cost.total).toEqual({ calls: 10, inputTokens: 10000, outputTokens: 2000, cost: null });
    expect(cost.pricesSet).toBe(false);
    expect(cost.perConversation).toEqual({ conversations: 2, calls: 5, inputTokens: 5000, outputTokens: 1000, cost: null });
    expect(cost.byMonth).toEqual([{ month: now.toISOString().slice(0, 7), calls: 10, inputTokens: 10000, outputTokens: 2000, cost: null }]);
    expect(cost.byKind.map((k: any) => [k.kind, k.calls])).toEqual([["check", 3], ["draft", 3], ["suggestion", 3], ["summary", 1]]);
    expect((await t.call(t.cookieB, `/api/desk/reports?${q}`)).body.cost.total.calls).toBe(0);
  });

  it("with the builder's own prices set, cost is the token counts times those prices and nothing else", async () => {
    process.env.INBOX_PRICE_IN_PER_MTOK = "2"; process.env.INBOX_PRICE_OUT_PER_MTOK = "10";
    try {
      const now = new Date(), q = `from=${new Date(now.getTime() - 86400_000).toISOString()}&to=${new Date(now.getTime() + 86400_000).toISOString()}`;
      const cost = (await t.call(t.cookieA, `/api/desk/reports?${q}`)).body.cost;
      // Each draft is followed by the agreement check, so 10000 in at 2 per million is 0.02; 2000 out at 10 per million is 0.02.
      expect(cost.total.cost).toBe(0.04); expect(cost.perConversation.cost).toBe(0.02); expect(cost.pricesSet).toBe(true);
    } finally { delete process.env.INBOX_PRICE_IN_PER_MTOK; delete process.env.INBOX_PRICE_OUT_PER_MTOK; }
  });

  it("the stand-in model costs nothing and records nothing", async () => {
    const before = (await t.rowsA(`SELECT count(*)::int n FROM model_calls`))[0].n;
    await mail("cost-none@example.com");
    expect((await t.rowsA(`SELECT count(*)::int n FROM model_calls`))[0].n).toBe(before);
  });
});

describe("review of AI answers by sample (task 137)", () => {
  it("picks answers nobody has looked at, a person marks each right or wrong, and the share that was right is kept by week", async () => {
    for (let i = 0; i < 4; i++) await chat(`visitor-sample-000${i}`, ["What are your opening hours?", "How long is the frame warranty?", "Do you ship parts?", "Can I return an unused item?"][i]);
    const added = (await post("/api/desk/review-samples", { count: 3 })).added;
    expect(added).toBe(3);
    const got = (await t.call(t.cookieA, "/api/desk/review-samples")).body;
    expect(got.samples.length).toBe(3);
    expect(got.samples[0]).toMatchObject({ question: expect.any(String), answer: expect.any(String), article_title: expect.any(String) });
    // The same answer is never sampled twice.
    await post("/api/desk/review-samples", { count: 50 });
    const all = (await t.call(t.cookieA, "/api/desk/review-samples")).body.samples as Array<any>;
    expect(new Set(all.map((s) => s.id)).size).toBe(all.length);
    expect((await t.rowsA(`SELECT count(DISTINCT message_id)::int d, count(*)::int n FROM answer_reviews WHERE kind = 'sample'`))[0]).toMatchObject({ d: all.length, n: all.length });
    expect((await post(`/api/desk/review-samples/${all[0].id}`, { verdict: "maybe" })).ok).toBe(false);
    expect((await post(`/api/desk/review-samples/${all[0].id}`, { verdict: "right" }, t.cookieB)).ok).toBe(false);
    expect((await post(`/api/desk/review-samples/${all[0].id}`, { verdict: "right" })).ok).toBe(true);
    expect((await post(`/api/desk/review-samples/${all[1].id}`, { verdict: "right" })).ok).toBe(true);
    expect((await post(`/api/desk/review-samples/${all[2].id}`, { verdict: "wrong", note: "The hours changed last month." })).ok).toBe(true);
    expect((await post(`/api/desk/review-samples/${all[2].id}`, { verdict: "right" })).ok).toBe(false);
    const scores = (await t.call(t.cookieA, "/api/desk/review-samples")).body.scores;
    expect(scores).toEqual([{ week: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), reviewed: 3, right: 2, share: 0.667 }]);
    // An answer found wrong by sample lands on the list of answers to fix.
    expect(((await t.call(t.cookieA, "/api/desk/reviews")).body.reviews as Array<any>).some((r) => r.reason === "The hours changed last month.")).toBe(true);
    expect((await t.call(t.cookieB, "/api/desk/review-samples")).body).toEqual({ samples: [], scores: [] });
  });
});
