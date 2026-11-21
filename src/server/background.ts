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
