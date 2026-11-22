/** Work the server does on a timer, for every account. One account failing never stops the others. */
import { sys } from "./db";
import { sendDue } from "./desk";
import { pollAll } from "./mailbox";

async function accounts(): Promise<Array<{ id: number; name: string; text_line: string | null }>> {
  return (await sys((q) => q.query<{ id: number; name: string; text_line: string | null }>(`SELECT id, name, text_line FROM accounts ORDER BY id`))).rows;
}
export async function sendDueAll(now = new Date()): Promise<void> {
  for (const a of await accounts()) await sendDue(a, now).catch((e) => console.error(`[send-due] account ${a.id}: ${(e as Error)?.message}`));
}
export async function pollAllAccounts(): Promise<void> {
  for (const a of await accounts()) await pollAll(a.id).catch((e) => console.error(`[mailbox] account ${a.id}: ${(e as Error)?.message}`));
}

/** Once a day: delete conversations older than each account keeps them. */
export async function retentionAll(now = new Date()): Promise<void> {
  const { applyRetention } = await import("./privacy");
  for (const a of await accounts()) await applyRetention(a.id, now).catch((e) => console.error(`[retention] account ${a.id}: ${(e as Error)?.message}`));
}

/**
 * The background work, as jobs in the queue. Each repeating kind has one row for the whole install, so with several
 * server processes each tick is still done once. Every one of these is safe to run again after a crash.
 */
export async function registerJobs(): Promise<void> {
  const { defineJob, pruneJobs } = await import("./jobs");
  const { runAllTimers } = await import("./targets");
  // Reply-time warnings, missed targets and escalation. It alerts staff; it never sends to a customer.
  defineJob("timers", { everySeconds: 60 }, async (_j, now) => { await runAllTimers(now); });
  // Replies whose undo window or "send later" time has passed. The send ledger keeps each to one send.
  defineJob("send_due", { everySeconds: 5, lockSeconds: 300 }, async (_j, now) => { await sendDueAll(now); });
  defineJob("mailbox_poll", { everySeconds: 120, lockSeconds: 300 }, async () => { await pollAllAccounts(); });
  defineJob("retention", { everySeconds: 86_400, lockSeconds: 1800 }, async (_j, now) => { await retentionAll(now); });
  // Erased people whose hold has passed are deleted for good.
  defineJob("erase_purge", { everySeconds: 3600, lockSeconds: 900 }, async (_j, now) => (await import("./privacy")).purgeErased(now));
  defineJob("jobs_prune", { everySeconds: 3600 }, async (_j, now) => ({ removed: await pruneJobs(now) }));
  // A large import, started from the desk and done here so the request does not wait on it.
  defineJob("import", { lockSeconds: 900 }, async (job) => {
    const { importHistory, parseExport } = await import("./importers");
    const p = job.payload as { source: any; content: string; ownAddresses?: string[]; staff: any };
    const parsed = await parseExport(p.source, p.content, { ownAddresses: p.ownAddresses });
    if (!parsed.tickets.length) return { ok: false, why: parsed.problems[0] ?? "Nothing in the file could be read as a ticket.", problems: parsed.problems.slice(0, 50) };
    return importHistory(p.staff, p.source, parsed);
  });
}
