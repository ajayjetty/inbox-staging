import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { boot, type Booted } from "./helper";

let t: Booted;
let jobs: typeof import("../src/server/jobs");
const all = async (where = "true") => (await (await import("../src/server/db")).sys((q) => q.query<any>(`SELECT * FROM jobs WHERE ${where} ORDER BY id`))).rows;
const at = (ms: number) => new Date(Date.now() + ms);
beforeAll(async () => {
  t = await boot();
  jobs = await import("../src/server/jobs");
  await (await import("../src/server/background")).registerJobs();
});
afterAll(async () => { (await import("../src/server/carriers")).setCarrierForTests(null); await t.stop(); });

describe("the job queue (task 174)", () => {
  it("each repeating kind has one row for the whole install, however many processes start", async () => {
    await Promise.all([jobs.ensureRecurring(), jobs.ensureRecurring(), jobs.ensureRecurring()]);
    await jobs.ensureRecurring();
    const rows = await all("unique_key LIKE 'every:%'");
    expect(rows.map((r) => r.kind).sort()).toEqual(["erase_purge", "jobs_prune", "mailbox_poll", "retention", "send_due", "timers"]);
    expect(rows.every((r) => r.state === "queued" && r.account_id === null)).toBe(true);
  });

  it("a due job is done once and set for its next time; a job not yet due is left alone", async () => {
    const now = at(1000);
    expect(await jobs.runDueJobs("w1", now)).toEqual({ done: 6, failed: 0 });
    const rows = await all("unique_key LIKE 'every:%'");
    const next = Object.fromEntries(rows.map((r) => [r.kind, Math.round((new Date(r.run_at).getTime() - now.getTime()) / 1000)]));
    expect(next).toEqual({ timers: 60, send_due: 5, mailbox_poll: 120, retention: 86400, jobs_prune: 3600, erase_purge: 3600 });
    expect(rows.every((r) => r.state === "queued" && r.locked_by === null && r.attempts === 0)).toBe(true);
    expect(await jobs.runDueJobs("w1", at(3000))).toEqual({ done: 0, failed: 0 });
    expect(await jobs.runDueJobs("w1", at(7000))).toEqual({ done: 1, failed: 0 }); // only the five-second one
  });

  it("when several workers ask at the same moment, a job goes to exactly one of them", async () => {
    jobs.defineJob("count_me", {}, async () => "ok");
    for (let i = 0; i < 3; i++) await jobs.enqueue("count_me", { i });
    const got = await Promise.all(["a", "b", "c", "d", "e", "f", "g", "h"].map((w) => jobs.claimJob(w, at(0))));
    const mine = got.filter((j) => j?.kind === "count_me");
    expect(mine.length).toBe(3);
    expect(new Set(mine.map((j) => j!.id)).size).toBe(3);
    const rows = await all("kind = 'count_me'");
    expect(rows.every((r) => r.state === "running" && r.attempts === 1)).toBe(true);
    expect(new Set(rows.map((r) => r.locked_by)).size).toBe(3);
    await (await import("../src/server/db")).sys((q) => q.query(`DELETE FROM jobs WHERE kind = 'count_me'`));
  });

  it("the same unique key is added once", async () => {
    jobs.defineJob("once_only", {}, async () => "ok");
    const first = await jobs.enqueue("once_only", {}, { uniqueKey: "only-one" });
    expect(first).toBeGreaterThan(0);
    expect(await jobs.enqueue("once_only", {}, { uniqueKey: "only-one" })).toBeNull();
    expect((await all("kind = 'once_only'")).length).toBe(1);
  });

  it("a job that fails is tried again later, waiting longer each time, then marked failed with its reason and its payload emptied", async () => {
    let tries = 0;
    jobs.defineJob("always_fails", {}, async () => { tries++; throw new Error("could not reach ada.moreno@example.com on +12025550143"); });
    const id = (await jobs.enqueue("always_fails", { secret: "customer words" }, { maxAttempts: 3 }))!;
    const row = async () => (await all(`id = ${id}`))[0];
    const quiet = console.error; console.error = () => {};
    try {
      let now = at(0);
      expect(await jobs.runDueJobs("w1", now)).toMatchObject({ failed: 1 });
      expect(await row()).toMatchObject({ state: "queued", attempts: 1, last_error: "could not reach [email] on [phone]" });
      expect(Math.round((new Date((await row()).run_at).getTime() - now.getTime()) / 1000)).toBe(10);
      expect((await jobs.runDueJobs("w1", at(5000))).failed).toBe(0); // not yet
      now = at(11_000); await jobs.runDueJobs("w1", now);
      expect(Math.round((new Date((await row()).run_at).getTime() - now.getTime()) / 1000)).toBe(20);
      await jobs.runDueJobs("w1", at(60_000));
      expect(await row()).toMatchObject({ state: "failed", attempts: 3, payload: {}, last_error: "could not reach [email] on [phone]" });
      expect(tries).toBe(3);
      await jobs.runDueJobs("w1", at(3_600_000));
      expect(tries).toBe(3);
    } finally { console.error = quiet; }
  });

  it("a worker that dies mid-job loses its claim when the time runs out, and another worker takes the job", async () => {
    let runs = 0;
    jobs.defineJob("slow", { lockSeconds: 30 }, async () => { runs++; if (runs === 1) await new Promise(() => {}); return "second time lucky"; });
    const id = (await jobs.enqueue("slow", {}))!;
    void jobs.runDueJobs("dies", at(0)); // never comes back: the worker is gone
    await new Promise((r) => setTimeout(r, 100));
    expect((await all(`id = ${id}`))[0]).toMatchObject({ state: "running", locked_by: "dies" });
    expect(await jobs.claimJob("other", at(20_000))).toBeNull(); // the claim still holds
    expect(await jobs.runDueJobs("other", at(31_000), 1)).toEqual({ done: 1, failed: 0 });
    expect((await all(`id = ${id}`))[0]).toMatchObject({ state: "done", attempts: 2, result: "second time lucky" });
  });
});

describe("a job that takes the server down", () => {
  it("a slow worker that comes back after another took its job changes nothing", async () => {
    let finishFirst = () => {}, runs = 0;
    jobs.defineJob("comes_back", { lockSeconds: 1 }, async () => { if (++runs === 1) { await new Promise<void>((r) => { finishFirst = r; }); return "late"; } return "in time"; });
    const id = (await jobs.enqueue("comes_back", {}))!;
    const first = jobs.runDueJobs("slow", at(0), 1);
    for (let i = 0; i < 50 && runs === 0; i++) await new Promise((r) => setTimeout(r, 20));
    await jobs.runDueJobs("quick", at(5000), 1);
    finishFirst(); await first;
    expect((await all(`id = ${id}`))[0]).toMatchObject({ state: "done", result: "in time" });
  });

  it("is given up after the tries it was allowed, and its payload is emptied; a repeating job is never given up", async () => {
    let runs = 0;
    jobs.defineJob("crasher", { lockSeconds: 1 }, async () => { runs++; await new Promise(() => {}); });
    const id = (await jobs.enqueue("crasher", { words: "customer words" }, { maxAttempts: 2 }))!;
    for (let i = 0; i < 5; i++) await jobs.claimJob(`dies-${i}`, at(i * 5000)).then((j) => { if (j?.id === id) runs++; });
    expect(runs).toBe(2);
    expect((await all(`id = ${id}`))[0]).toMatchObject({ state: "failed", payload: {}, last_error: expect.stringMatching(/stopped before this was finished/) });
    const { sys } = await import("../src/server/db");
    await sys((q) => q.query(`UPDATE jobs SET state = 'running', attempts = 99, locked_until = now() - interval '1 hour' WHERE unique_key = 'every:timers'`));
    await jobs.runDueJobs("w1", at(60_000));
    expect((await all("unique_key = 'every:timers'"))[0]).toMatchObject({ state: "queued", attempts: 0 });
  });
});

describe("a crash in the middle of a send does not send twice", () => {
  it("the reply reaches the carrier once; the second worker does not send it again, and a person is told it may or may not have gone", async () => {
    const { setCarrierForTests } = await import("../src/server/carriers");
    const handed: string[] = [];
    // The carrier takes the message, and then the process "dies" before any answer is recorded.
    setCarrierForTests({ name: "test-carrier", send: async (m: any) => { handed.push(m.to); if (handed.length === 1) await new Promise(() => {}); return { ok: true, id: `c-${handed.length}` }; } } as any);
    await t.mailIn({ from: "crash.case@example.com", subject: "Parts", text: "Do you ship parts?" });
    const conv = (await t.rowsA<{ id: number }>(`SELECT id FROM conversations WHERE visitor_email = 'crash.case@example.com'`))[0].id;
    const out = (await t.call(t.cookieA, `/api/desk/conversations/${conv}/reply`, { body: "Yes, within the country.", sendAt: at(60_000).toISOString() })).body;
    expect(out).toMatchObject({ sent: false });
    const draft = async () => (await t.rowsA<any>(`SELECT status, approved_by FROM drafts WHERE id = $1`, [out.draftId]))[0];
    expect(await draft()).toEqual({ status: "scheduled", approved_by: t.userA });

    // (Earlier tests moved the clock about; put the repeating jobs back to "due now".)
    await (await import("../src/server/db")).sys((q) => q.query(`UPDATE jobs SET run_at = now(), state = 'queued', locked_by = NULL, locked_until = NULL WHERE unique_key LIKE 'every:%'`));
    // Worker one picks up the send job when the reply is due, hands the message to the carrier, and never returns.
    void jobs.runDueJobs("worker-that-dies", at(61_000));
    for (let i = 0; i < 50 && handed.length === 0; i++) await new Promise((r) => setTimeout(r, 100));
    expect(handed).toEqual(["crash.case@example.com"]);
    expect((await t.rowsA<any>(`SELECT status FROM sent_messages WHERE recipient = 'crash.case@example.com'`))[0].status).toBe("claimed");
    expect((await all("kind = 'send_due'"))[0]).toMatchObject({ state: "running", locked_by: "worker-that-dies" });

    // The claim on the job runs out. Worker two takes the job and looks at the same reply.
    await jobs.runDueJobs("worker-two", at(61_000 + 301_000));
    expect(handed.length).toBe(1); // not handed to the carrier again
    expect((await draft()).status).toBe("scheduled"); // within five minutes of the first try it is treated as still going

    // Once the first try is old enough that it cannot still be going, the reply is handed back to a person. Still one send.
    await t.rowsA(`UPDATE sent_messages SET created_at = now() - interval '6 minutes' WHERE recipient = 'crash.case@example.com'`);
    await jobs.runDueJobs("worker-two", at(61_000 + 301_000 + 10_000));
    expect(handed.length).toBe(1);
    expect(await draft()).toEqual({ status: "waiting", approved_by: null });
    const alert = (await t.rowsA<{ body: string }>(`SELECT body FROM alerts WHERE conversation_id = $1 AND kind = 'scheduled_not_sent'`, [conv]))[0].body;
    expect(alert).toMatch(/may or may not have gone/);
    expect((await t.rowsA(`SELECT 1 FROM messages WHERE conversation_id = $1 AND sender = 'person'`, [conv])).length).toBe(0);
    // And however often the queue runs after that, nothing more goes.
    for (let i = 1; i <= 3; i++) await jobs.runDueJobs("worker-two", at(61_000 + 400_000 + i * 6000));
    expect(handed.length).toBe(1);
    // Pressing Send on the same words is refused too: only a person changing the words sends it afresh.
    const again = (await t.call(t.cookieA, `/api/desk/conversations/${conv}/reply`, { body: "Yes, within the country." })).body;
    expect(again.sent).not.toBe(true);
    expect(handed.length).toBe(1);
    setCarrierForTests(null);
  });
});

describe("a large import as a background job", () => {
  it("is queued by the desk, done by a worker, and its result can be read by that account only; the file is not kept", async () => {
    const content = readFileSync("examples/import/zendesk.json", "utf8");
    const queued = (await t.call(t.cookieA, "/api/desk/import", { source: "zendesk", content, background: true })).body;
    expect(queued).toMatchObject({ ok: true, background: true, tickets: 4 });
    expect((await t.call(t.cookieA, `/api/desk/jobs/${queued.jobId}`)).body).toMatchObject({ state: "queued", result: null });
    expect((await t.rowsA(`SELECT 1 FROM conversations WHERE imported_from = 'zendesk'`)).length).toBe(0);
    expect((await t.call(t.cookieB, `/api/desk/jobs/${queued.jobId}`)).status).toBe(404);
    await jobs.runDueJobs("w1", at(1000));
    const done = (await t.call(t.cookieA, `/api/desk/jobs/${queued.jobId}`)).body;
    expect(done).toMatchObject({ state: "done", result: { ok: true, tickets: 4, messages: 8, notes: 1 } });
    expect((await t.rowsA(`SELECT 1 FROM conversations WHERE imported_from = 'zendesk'`)).length).toBe(4);
    const row = (await all(`id = ${queued.jobId}`))[0];
    expect(row.payload).toEqual({});
    expect(JSON.stringify(row)).not.toMatch(/greta|kettle/i);
    // Finished jobs are removed after a week.
    expect(await jobs.pruneJobs(at(6 * 86400_000))).toBe(0);
    expect(await jobs.pruneJobs(at(8 * 86400_000))).toBeGreaterThanOrEqual(1);
    expect((await t.call(t.cookieA, `/api/desk/jobs/${queued.jobId}`)).status).toBe(404);
  });
});

describe("a draft left through the API is an ordinary draft when sent", () => {
  it("sending it does not mark the ticket solved or record a satisfaction question (a bug found and fixed in this step)", async () => {
    const key = (await t.call(t.cookieA, "/api/desk/api-keys", { name: "Jobs test", scopes: ["read", "write"] })).body.key;
    const api = async (path: string, body: unknown) => (await (await fetch(`${t.base}/api/v1${path}`, { method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/json" }, body: JSON.stringify(body) })).json()) as any;
    const id = (await api("/conversations", { channel: "email", external_id: "api-draft-fix", message: "Do you ship parts?", customer: { email: "api.draft@example.com" } })).conversation_id;
    const left = await api(`/conversations/${id}/drafts`, { body: "Yes, within the country." });
    expect((await t.rowsA<any>(`SELECT made_by FROM drafts WHERE id = $1`, [left.id]))[0].made_by).toBe("api");
    expect((await t.call(t.cookieA, `/api/desk/drafts/${left.id}/send`, {})).body.sent).toBe(true);
    expect((await t.rowsA<any>(`SELECT status, csat_asked_at FROM conversations WHERE id = $1`, [id]))[0]).toEqual({ status: "waiting_customer", csat_asked_at: null });
    expect((await t.rowsA(`SELECT 1 FROM audit WHERE conversation_id = $1 AND action = 'satisfaction_asked'`, [id])).length).toBe(0);
    expect((await t.rowsA(`SELECT 1 FROM messages WHERE conversation_id = $1 AND sender = 'person'`, [id])).length).toBe(1);
  });
});
