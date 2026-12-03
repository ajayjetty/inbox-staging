import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { boot, type Booted } from "./helper";

let t: Booted;
beforeAll(async () => { t = await boot(); });
afterAll(async () => { await t.stop(); });

/** Erlang C written out from the textbook formula with factorials, to check the working version against. */
const textbook = (n: number, a: number): number => {
  const fact = (k: number): number => (k <= 1 ? 1 : k * fact(k - 1));
  let sum = 0;
  for (let k = 0; k < n; k++) sum += a ** k / fact(k);
  const top = (a ** n / fact(n)) * (n / (n - a));
  return top / (sum + top);
};

describe("the queue model (roadmap item 11)", () => {
  it("Erlang C gives the textbook chance of waiting", async () => {
    const { erlangC } = await import("../src/server/staffing");
    expect(erlangC(3, 2)).toBeCloseTo(4 / 9, 10);
    for (const [n, a] of [[2, 1], [5, 4.2], [7, 5], [12, 9.5], [20, 17]] as const) expect(erlangC(n, a)).toBeCloseTo(textbook(n, a), 9);
    expect(erlangC(3, 3)).toBe(1);
    expect(erlangC(4, 0)).toBe(0);
  });

  it("people needed is the fewest who meet the target, and more work or a tighter target never needs fewer", async () => {
    const { peopleNeeded, serviceLevel } = await import("../src/server/staffing");
    // 60 messages an hour, 5 minutes each: 5 Erlangs of work. 80 per cent within 2 minutes.
    const n = peopleNeeded(60, 5, 2, 0.8)!;
    expect(serviceLevel(n, 60, 5, 2)).toBeGreaterThanOrEqual(0.8);
    expect(serviceLevel(n - 1, 60, 5, 2)).toBeLessThan(0.8);
    expect(n).toBeGreaterThan(5);
    expect(peopleNeeded(120, 5, 2, 0.8)!).toBeGreaterThanOrEqual(n);
    expect(peopleNeeded(60, 5, 1, 0.8)!).toBeGreaterThanOrEqual(n);
    expect(peopleNeeded(60, 5, 2, 0.95)!).toBeGreaterThanOrEqual(n);
    expect(peopleNeeded(0, 5, 2, 0.8)).toBe(0);
    expect(peopleNeeded(100_000, 60, 1, 0.99)).toBeNull();
  });

  it("the forecast is the average and the busiest of past weeks, and its miss is measured, not claimed", async () => {
    const { forecastOf, missOf } = await import("../src/server/staffing");
    const week = (slot: number, n: number) => { const w = new Array(168).fill(0); w[slot] = n; return w; };
    const f = forecastOf([week(10, 2), week(10, 4), week(10, 6)]);
    expect(f[10]).toEqual({ mean: 4, busiest: 6 });
    expect(f[11]).toEqual({ mean: 0, busiest: 0 });
    expect(missOf(new Array(168).fill(0).map((_, i) => (i === 10 ? 3 : 0)), week(10, 6))).toBeCloseTo(0.5);
    expect(missOf(new Array(168).fill(1), new Array(168).fill(0))).toBeNull();
  });

  it("refuses inputs out of range, and invents none: handling time and target must be given", async () => {
    const { staffingInput } = await import("../src/server/staffing");
    expect(staffingInput({ within: 60, share: 80 })).toMatchObject({ why: expect.stringMatching(/minutes one reply takes/) });
    expect(staffingInput({ handle: 5, share: 80 })).toMatchObject({ why: expect.stringMatching(/within how many minutes/) });
    expect(staffingInput({ handle: 5, within: 60 })).toMatchObject({ why: expect.stringMatching(/share of messages/) });
    expect(staffingInput({ handle: 5, within: 60, share: 100 })).toHaveProperty("why");
    expect(staffingInput({ handle: 5, within: 60, share: 80, weeks: 1 })).toHaveProperty("why");
    expect(staffingInput({ handle: 5, within: 60, share: 80, shrink: 70 })).toHaveProperty("why");
    expect(staffingInput({ handle: "5", within: "60", share: "80" })).toEqual({ handleMin: 5, withinMin: 60, share: 0.8, weeks: 8, shrink: 0 });
  });
});

describe("the staffing report on an account's own messages", () => {
  // A fixed "now": Wednesday 18 March 2026, noon UTC. The full weeks before it start on 9, 2 and 23 Feb... March.
  const now = new Date("2026-03-18T12:00:00Z");
  let conv = 0, junk = 0;
  const put = async (at: string, n: number, into = conv) => { for (let i = 0; i < n; i++) await t.rowsA(`INSERT INTO messages (account_id, conversation_id, sender, body, created_at) VALUES ($1,$2,'customer','made-up question',$3) RETURNING id`, [t.accountA, into, new Date(new Date(at).getTime() + i * 60_000)]); };
  const zone = (tz: string) => t.rowsA(`INSERT INTO account_settings (account_id, timezone) VALUES ($1,$2) ON CONFLICT (account_id) DO UPDATE SET timezone = $2 RETURNING account_id`, [t.accountA, tz]);
  const input = { handleMin: 6, withinMin: 30, share: 0.8, weeks: 8, shrink: 0 };

  beforeAll(async () => {
    conv = (await t.mailIn({ from: "staffing@example.com", text: "Hello." })).body.conversationId;
    junk = (await t.mailIn({ from: "junk-staffing@example.com", text: "Buy now." })).body.conversationId;
    await t.rowsA(`UPDATE conversations SET junk = true WHERE id = $1 RETURNING id`, [junk]);
    // Tuesdays at 10:00 UTC: 2, then 4, then 6 messages, in the three full weeks before "now". This week's are not counted.
    await put("2026-02-24T10:05:00Z", 2); await put("2026-03-03T10:05:00Z", 4); await put("2026-03-10T10:05:00Z", 6); await put("2026-03-17T10:05:00Z", 9);
    // Junk is not work.
    await put("2026-03-10T10:20:00Z", 20, junk);
    await zone("UTC");
  });

  it("forecasts each hour from the weeks that exist, not from weeks before the desk began", async () => {
    const { staffing } = await import("../src/server/staffing");
    const r = await staffing(t.accountA, input, now);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.weeksUsed).toBe(3);
    const tue10 = r.slots.find((s) => s.day === "tue" && s.hour === 10)!;
    expect(tue10).toMatchObject({ expected: 4, busiest: 6 });
    expect(tue10.people).toBeGreaterThanOrEqual(1);
    expect(tue10.peopleBusiest).toBeGreaterThanOrEqual(tue10.people!);
    expect(r.slots.find((s) => s.day === "tue" && s.hour === 11)).toMatchObject({ expected: 0, people: 0 });
    expect(r.week.expected).toBe(4);
  });

  it("checks the method on the last full week: forecast from the weeks before it, against what came", async () => {
    const { staffing } = await import("../src/server/staffing");
    const r = await staffing(t.accountA, input, now);
    if (!r.ok) throw new Error(r.why);
    expect(r.check).toEqual({ forecastTotal: 3, actualTotal: 6, miss: 0.5, weeksUsed: 2 });
  });

  it("counts each message in the hour it arrived in the account's time zone", async () => {
    const { staffing } = await import("../src/server/staffing");
    await zone("America/New_York");
    const r = await staffing(t.accountA, input, now);
    if (!r.ok) throw new Error(r.why);
    // 10:05 UTC is 05:05 or 06:05 in New York, either side of the clocks changing on 8 March.
    const tue = r.slots.filter((s) => s.day === "tue" && s.expected > 0).map((s) => s.hour);
    expect(tue.every((h) => h === 5 || h === 6)).toBe(true);
    expect(r.slots.reduce((a, s) => a + s.expected, 0)).toBeCloseTo(4, 5);
    await zone("UTC");
  });

  it("messages that come while the desk is closed are added to the work of the first open hour", async () => {
    const { staffing } = await import("../src/server/staffing");
    await t.rowsA(`UPDATE account_settings SET hours = $2 WHERE account_id = $1 RETURNING account_id`, [t.accountA, JSON.stringify({ tue: [["12:00", "17:00"]] })]);
    const r = await staffing(t.accountA, input, now);
    if (!r.ok) throw new Error(r.why);
    const at10 = r.slots.find((s) => s.day === "tue" && s.hour === 10)!, at12 = r.slots.find((s) => s.day === "tue" && s.hour === 12)!;
    expect(at10).toMatchObject({ open: false, expected: 4, people: null });
    expect(at12).toMatchObject({ open: true, expected: 0, waiting: 4 });
    expect(at12.people).toBeGreaterThanOrEqual(1);
    expect(r.notes.join(" ")).toMatch(/About 4 messages a week arrive while the desk is closed/);
    await t.rowsA(`UPDATE account_settings SET hours = NULL WHERE account_id = $1 RETURNING account_id`, [t.accountA]);
  });

  it("with less than two full weeks it says so and forecasts nothing", async () => {
    const { staffing } = await import("../src/server/staffing");
    const r = await staffing(t.accountA, input, new Date("2026-03-04T12:00:00Z"));
    expect(r).toMatchObject({ ok: false, weeksUsed: 1, why: expect.stringMatching(/needs at least 2/) });
  });

  it("is a report address: open to staff of the account, checked at the door, and the other account sees only its own", async () => {
    const bad = await t.call(t.cookieA, "/api/desk/reports/staffing?within=30&share=80");
    expect(bad.status).toBe(400); expect(bad.body.error).toMatch(/minutes one reply takes/);
    const good = await t.call(t.cookieA, "/api/desk/reports/staffing?handle=6&within=30&share=80");
    expect(good.status).toBe(200);
    const other = await t.call(t.cookieB, "/api/desk/reports/staffing?handle=6&within=30&share=80");
    expect(other.status).toBe(200);
    expect(JSON.stringify(other.body)).not.toMatch(/made-up question/);
  });
});
