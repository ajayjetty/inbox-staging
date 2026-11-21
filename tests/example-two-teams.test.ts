import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { boot, type Booted } from "./helper";

let t: Booted;
beforeAll(async () => { t = await boot(); });
afterAll(async () => { await t.stop(); });

describe("the two-team example (task 74)", () => {
  it("loads with no problems and routes billing, outage, text and everything else as its file says", async () => {
    const { applySetup } = await import("../src/server/setupFile");
    const staff = { userId: t.userA, accountId: t.accountA, name: "Maya", email: "", role: "owner", accountName: "Harbor Bikes", textLine: null };
    const out = await applySetup(staff, JSON.parse(readFileSync("examples/two-teams/setup.json", "utf8")));
    expect(out).toEqual({ teams: 2, rules: 4, problems: [] });
    const teams = Object.fromEntries(((await t.call(t.cookieA, "/api/desk/teams")).body.teams as Array<any>).map((x) => [x.id, x.name]));
    const land = async (id: number) => { const r = (await t.rowsA(`SELECT team_id, priority, assigned_to, ARRAY(SELECT tag FROM conversation_tags x WHERE x.conversation_id = c.id ORDER BY tag) AS tags FROM conversations c WHERE id = $1`, [id]))[0]; return { team: teams[r.team_id], priority: r.priority, assigned: r.assigned_to != null, tags: r.tags }; };
    const mail = async (from: string, text: string) => (await t.mailIn({ from, text })).body.conversationId as number;
    expect(await land(await mail("ex1@example.com", "I was charged twice, please check my invoice."))).toEqual({ team: "Billing", priority: "normal", assigned: true, tags: ["billing"] });
    expect(await land(await mail("ex2@example.com", "Your app is down, I get error 500."))).toEqual({ team: "Technical", priority: "urgent", assigned: true, tags: ["outage"] });
    expect(await land(await mail("ex3@example.com", "How do I export my data?"))).toEqual({ team: "Technical", priority: "normal", assigned: true, tags: [] });
    await t.textIn({ From: "+12025550138", Body: "Quick question about my plan" });
    expect(await land((await t.rowsA(`SELECT id FROM conversations WHERE visitor_key = '+12025550138'`))[0].id)).toEqual({ team: "Technical", priority: "high", assigned: true, tags: [] });
    expect((await t.call(t.cookieA, "/api/desk/settings")).body).toMatchObject({ timezone: "Europe/Lisbon", firstReplyMinutes: 120, askSatisfaction: true });
    expect((await t.call(t.cookieA, "/api/desk/rules")).body.alwaysPerson).toContain("chargeback");
    // Loading it twice changes the teams in place and does not double them.
    expect((await applySetup(staff, JSON.parse(readFileSync("examples/two-teams/setup.json", "utf8")))).teams).toBe(2);
    expect(((await t.call(t.cookieA, "/api/desk/teams")).body.teams as Array<any>).length).toBe(2);
  });

  it("reports a rule that names a team the file does not make, instead of guessing", async () => {
    const { applySetup } = await import("../src/server/setupFile");
    const staff = { userId: t.userA, accountId: t.accountA, name: "Maya", email: "", role: "owner", accountName: "Harbor Bikes", textLine: null };
    const out = await applySetup(staff, { rules: [{ name: "To nowhere", actions: { team: "Sales" } }] });
    expect(out).toEqual({ teams: 0, rules: 0, problems: ["Rule To nowhere: there is no team called Sales"] });
  });
});
