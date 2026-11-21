/**
 * A connected mailbox: the builder's own email account, read over IMAP and sent through over SMTP. New mail is
 * fetched, filed like any other inbound mail (a draft, never a reply by itself), and remembered by its number so it
 * is fetched once. The password is stored encrypted and is never returned to the screen.
 */
import { withAccount } from "./db";
import { auditIn } from "./audit";
import { ENV } from "./env";
import { accountById, takeEmailFor, type InboundAttachment } from "./inbound";
import { decrypt, encrypt } from "./secrets";
import type { Staff } from "./auth";

const host = (v: unknown): string => String(v ?? "").trim().toLowerCase().slice(0, 200);
const port = (v: unknown, d: number): number => { const n = Math.round(Number(v)); return n > 0 && n < 65536 ? n : d; };

export async function listMailboxes(staff: Staff) {
  return (await withAccount(staff.accountId, (q) => q.query(`SELECT id, address, imap_host, imap_port, imap_secure, smtp_host, smtp_port, smtp_secure, username, active, last_checked, last_error, last_uid FROM mailboxes ORDER BY id`))).rows;
}

export async function saveMailbox(staff: Staff, input: Record<string, unknown>): Promise<{ ok: boolean; why?: string; id?: number }> {
  const address = String(input.address ?? "").trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(address)) return { ok: false, why: "Give the mailbox's email address." };
  const imapHost = host(input.imapHost), smtpHost = host(input.smtpHost), username = String(input.username ?? address).trim().slice(0, 200);
  if (!imapHost || !smtpHost) return { ok: false, why: "Give the incoming (IMAP) and outgoing (SMTP) server names." };
  const password = String(input.password ?? "");
  return withAccount(staff.accountId, async (q) => {
    const had = (await q.query(`SELECT id, password_enc FROM mailboxes WHERE address = $1`, [address])).rows[0];
    if (!had && !password) return { ok: false, why: "Give the mailbox's password." };
    const enc = password ? encrypt(password) : had.password_enc;
    const vals = [imapHost, port(input.imapPort, 993), input.imapSecure !== false, smtpHost, port(input.smtpPort, 465), input.smtpSecure !== false, username, enc, input.active !== false];
    const id = had
      ? (await q.query<{ id: number }>(`UPDATE mailboxes SET imap_host=$2, imap_port=$3, imap_secure=$4, smtp_host=$5, smtp_port=$6, smtp_secure=$7, username=$8, password_enc=$9, active=$10, last_error=NULL WHERE id=$1 RETURNING id`, [had.id, ...vals])).rows[0].id
      : (await q.query<{ id: number }>(`INSERT INTO mailboxes (account_id, address, imap_host, imap_port, imap_secure, smtp_host, smtp_port, smtp_secure, username, password_enc, active) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`, [staff.accountId, address, ...vals])).rows[0].id;
    await auditIn(q, staff.accountId, { kind: "person", userId: staff.userId }, "mailbox_saved", null, { mailboxId: id, address });
    return { ok: true, id };
  });
}

export type PollResult = { ok: boolean; fetched: number; filed: number; why?: string };

/** Fetch what is new in one mailbox and file it. Mail is left on the server; only our own counter moves. */
export async function pollMailbox(accountId: number, mailboxId: number): Promise<PollResult> {
  const box = (await withAccount(accountId, (q) => q.query(`SELECT * FROM mailboxes WHERE id = $1 AND active`, [mailboxId]))).rows[0];
  if (!box) return { ok: false, fetched: 0, filed: 0, why: "There is no such mailbox, or it is switched off." };
  const account = await accountById(accountId);
  if (!account) return { ok: false, fetched: 0, filed: 0, why: "There is no such account." };
  const { ImapFlow } = await import("imapflow");
  const { simpleParser } = await import("mailparser");
  const plain = ENV.smtpAllowPlainForTests;
  const client = new ImapFlow({ host: box.imap_host, port: box.imap_port, secure: !!box.imap_secure, auth: { user: box.username, pass: decrypt(box.password_enc) }, logger: false, disableAutoIdle: true, ...(plain ? { tls: { rejectUnauthorized: false } } : {}) });
  let fetched = 0, filed = 0, last = box.last_uid as number;
  try {
    await client.connect();
    const lock = await client.getMailboxLock("INBOX");
    try {
      const raw: Array<{ uid: number; source: Buffer }> = [];
      for await (const m of client.fetch({ uid: `${last + 1}:*` }, { uid: true, source: true }, { uid: true })) if (m.uid > last && m.source) raw.push({ uid: m.uid, source: m.source });
      for (const m of raw.sort((a, b) => a.uid - b.uid).slice(0, 200)) {
        fetched++;
        const p = await simpleParser(m.source);
        const one = (a: unknown): string => (a && typeof a === "object" && "text" in a ? String((a as { text: string }).text) : Array.isArray(a) ? a.map((x) => x.text).join(", ") : "");
        const headers: Record<string, unknown> = {};
        for (const [k, v] of p.headers) if (typeof v === "string") headers[k.toLowerCase()] = v; else if (k === "list" && v) headers["list-id"] = "list";
        const attachments: InboundAttachment[] = (p.attachments ?? []).filter((a) => !a.related).map((a) => ({ filename: a.filename ?? null, mime: a.contentType, content: a.content }));
        const out = await takeEmailFor(account, { to: box.address, from: one(p.from), cc: one(p.cc), subject: p.subject ?? "", text: p.text ?? "", html: typeof p.html === "string" ? p.html : undefined,
          messageId: p.messageId, inReplyTo: p.inReplyTo, references: p.references as string | string[] | undefined, headers, attachments });
        if (out.status === 200 && out.conversationId) filed++;
        last = m.uid;
        // The counter moves after each mail is filed, so a failure part way does not fetch the earlier ones twice.
        await withAccount(accountId, (q) => q.query(`UPDATE mailboxes SET last_uid = $2 WHERE id = $1`, [mailboxId, last]));
      }
    } finally { lock.release(); }
    await client.logout();
    await withAccount(accountId, async (q) => { await q.query(`UPDATE mailboxes SET last_checked = now(), last_error = NULL WHERE id = $1`, [mailboxId]); if (fetched) await auditIn(q, accountId, { kind: "system" }, "mailbox_checked", null, { mailboxId, fetched, filed }); });
    return { ok: true, fetched, filed };
  } catch (e) {
    const why = String((e as Error)?.message ?? e).slice(0, 300);
    try { client.close(); } catch { /* already closed */ }
    await withAccount(accountId, (q) => q.query(`UPDATE mailboxes SET last_checked = now(), last_error = $2 WHERE id = $1`, [mailboxId, why]));
    return { ok: false, fetched, filed, why };
  }
}

export async function pollAll(accountId: number): Promise<void> {
  const ids = (await withAccount(accountId, (q) => q.query<{ id: number }>(`SELECT id FROM mailboxes WHERE active ORDER BY id`))).rows.map((r) => r.id);
  for (const id of ids) await pollMailbox(accountId, id).catch((e) => console.error(`[mailbox] ${id}: ${(e as Error)?.message}`));
}
