/**
 * Loading a complete example desk into an account: its settings, teams, routing rules, rules for the AI, articles
 * and saved replies, and a few made-up conversations filed the way real ones arrive, so each has its draft, its
 * team and its place in the list. Nothing is sent: an example conversation is a customer writing in, never a reply.
 *
 * The examples live in examples/desks. Each is two files: setup.json (the same shape `scripts/apply-setup.mts` takes)
 * and sample.json (saved replies, conversations, and the questions its test asks).
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { applySetup, type SetupFile } from "./setupFile";
import { saveSavedReply } from "./tickets";
import { accountById, takeChatMessage, takeEmailFor } from "./inbound";
import { inboxAddressFor } from "./emailAddress";
import { withAccount } from "./db";
import { auditIn } from "./audit";
import { deleteConversations } from "./privacy";
import type { Staff } from "./auth";

export const EXAMPLE_DESKS = ["shop", "software", "service"] as const;
export type ExampleDesk = (typeof EXAMPLE_DESKS)[number];
export type Sample = {
  savedReplies: Array<{ title: string; body: string }>;
  conversations: Array<{ channel: "email" | "web"; from?: string; subject?: string; visitor?: string; text: string }>;
  questions: Array<{ q: string; article: string | null }>;
  expect: Record<string, string>;
};
export const readExampleDesk = (name: ExampleDesk, root = "examples/desks"): { setup: SetupFile; sample: Sample; dir: string } => {
  const dir = path.join(root, name);
  return { setup: JSON.parse(readFileSync(path.join(dir, "setup.json"), "utf8")), sample: JSON.parse(readFileSync(path.join(dir, "sample.json"), "utf8")), dir };
};

export async function loadExampleDesk(staff: Staff, name: ExampleDesk, root?: string): Promise<{ ok: boolean; why?: string; teams: number; rules: number; articles: number; savedReplies: number; conversations: number; problems: string[] }> {
  const empty = { teams: 0, rules: 0, articles: 0, savedReplies: 0, conversations: 0, problems: [] as string[] };
  if (!(EXAMPLE_DESKS as readonly string[]).includes(name)) return { ok: false, why: `Pick one of: ${EXAMPLE_DESKS.join(", ")}.`, ...empty };
  const { setup, sample, dir } = readExampleDesk(name, root);
  const account = await accountById(staff.accountId);
  if (!account) return { ok: false, why: "There is no such account.", ...empty };
  const applied = await applySetup(staff, setup, dir);
  let savedReplies = 0;
  for (const r of sample.savedReplies) if ((await saveSavedReply(staff, r.title, r.body)).ok) savedReplies++;
  let conversations = 0;
  const filed: number[] = [];
  for (const [i, c] of sample.conversations.entries()) {
    if (c.channel === "web") {
      const visitor = c.visitor ?? `example-visitor-${name}-${i}`.padEnd(24, "0");
      // Asked once: loading the same example again does not ask the chat the same question twice.
      const had = (await withAccount(staff.accountId, (q) => q.query<{ id: number }>(`SELECT id FROM conversations WHERE channel = 'web' AND visitor_key = $1`, [visitor]))).rows[0];
      filed.push(had ? had.id : (await takeChatMessage(account, visitor, c.text)).conversationId);
      conversations++; continue;
    }
    // The message id is fixed, so loading the same example twice files each mail once.
    const out = await takeEmailFor(account, { to: inboxAddressFor(account), from: c.from!, subject: c.subject, text: c.text, messageId: `<example-${name}-${i}@inbox.example>` });
    if (out.status === 200) { conversations++; if (out.conversationId) filed.push(out.conversationId); } else applied.problems.push(`Sample mail "${c.subject}": ${out.why ?? out.status}`);
  }
  // The made-up conversations are marked, so they can be told from real ones and removed in one go.
  await withAccount(staff.accountId, async (q) => {
    if (filed.length) await q.query(`UPDATE conversations SET imported_from = 'example' WHERE id = ANY($1::int[])`, [filed]);
    await auditIn(q, staff.accountId, { kind: "person", userId: staff.userId }, "example_loaded", null, { example: name, conversations: filed.length });
  });
  return { ok: true, teams: applied.teams, rules: applied.rules, articles: setup.articles?.length ?? 0, savedReplies, conversations, problems: applied.problems };
}

/**
 * Take the example conversations out again, with the made-up customers who have nothing else. Articles, teams and
 * rules stay: they are settings, and by now may have been edited. Real conversations are never touched.
 */
export async function removeExampleData(staff: Staff): Promise<{ ok: boolean; conversations: number; customers: number }> {
  return withAccount(staff.accountId, async (q) => {
    const ids = (await q.query<{ id: number }>(`SELECT id FROM conversations WHERE imported_from = 'example'`)).rows.map((r) => r.id);
    if (!ids.length) return { ok: true, conversations: 0, customers: 0 };
    const people = (await q.query<{ id: number }>(`SELECT DISTINCT customer_id AS id FROM conversations WHERE id = ANY($1::int[]) AND customer_id IS NOT NULL`, [ids])).rows.map((r) => r.id);
    const out = await deleteConversations(q, ids);
    // Remember the mails were example mails no longer, so the example can be loaded afresh later.
    await q.query(`DELETE FROM inbound_seen WHERE provider_key LIKE 'email:<example-%'`);
    const gone = people.length ? (await q.query(`DELETE FROM customers c WHERE c.id = ANY($1::int[]) AND c.merged_into IS NULL AND NOT EXISTS (SELECT 1 FROM conversations v WHERE v.customer_id = c.id) AND NOT EXISTS (SELECT 1 FROM customers m WHERE m.merged_into = c.id) RETURNING id`, [people])).rows.length : 0;
    await auditIn(q, staff.accountId, { kind: "person", userId: staff.userId }, "example_removed", null, { conversations: out.counts.conversations, customers: gone, auditRows: out.auditRows });
    return { ok: true, conversations: out.counts.conversations ?? 0, customers: gone };
  });
}

/** Where a new account stands, for the first-run guide. Each line is read from the account's own data, not remembered. */
export async function firstRun(staff: Staff, team: { people: number; twoStep: boolean }): Promise<{ steps: Array<{ key: string; done: boolean; text: string; where: string }>; exampleConversations: number; fresh: boolean }> {
  return withAccount(staff.accountId, async (q) => {
    const n = async (sql: string) => Number((await q.query<{ n: number }>(sql)).rows[0].n);
    const articles = await n(`SELECT count(*)::int AS n FROM articles WHERE state = 'live'`), real = await n(`SELECT count(*)::int AS n FROM conversations WHERE imported_from IS DISTINCT FROM 'example'`);
    const example = await n(`SELECT count(*)::int AS n FROM conversations WHERE imported_from = 'example'`), sentAny = await n(`SELECT count(*)::int AS n FROM drafts WHERE status = 'sent'`);
    const mail = await n(`SELECT count(*)::int AS n FROM mailboxes`) + await n(`SELECT count(*)::int AS n FROM conversations WHERE channel = 'email' AND imported_from IS NULL`);
    const chats = await n(`SELECT count(*)::int AS n FROM conversations WHERE channel = 'web' AND imported_from IS NULL`);
    return {
      fresh: articles === 0 && real === 0 && example === 0, exampleConversations: example,
      steps: [
        { key: "articles", done: articles > 0, text: "Write what you want the AI to be able to say: a few short articles (opening hours, returns, prices). Or load an example desk and edit it.", where: "Knowledge" },
        { key: "try", done: example > 0 || real > 0, text: "See a conversation arrive: load an example, or ask the chat a question yourself.", where: "Conversations" },
        { key: "send", done: sentAny > 0, text: "Open a conversation, read the draft, change it if you like, and press Send. In catcher mode it goes nowhere: it is kept under Sent.", where: "Conversations" },
        { key: "chat", done: chats > 0, text: "Put the chat on your website: one line to paste.", where: "Setup" },
        { key: "email", done: mail > 0, text: "Bring your email in: forward your support address, or connect the mailbox.", where: "Setup" },
        { key: "people", done: team.people > 1 && team.twoStep, text: "Add the people who will answer, each with the lowest role that lets them work, and turn on two-step sign-in for yourself.", where: "People and security" },
      ],
    };
  });
}
