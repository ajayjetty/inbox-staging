/**
 * Carriers hand an approved message to the outside world. There are two kinds:
 *  - the catcher (the default): writes the message to the `outbox` table and nothing leaves the machine;
 *  - a live carrier: used only when INBOX_LIVE_SEND=yes and the builder's own settings are in place. For email that
 *    is the account's own connected mailbox (SMTP), or else a mail service key. For text it is the text carrier.
 * Only sendDoor.ts may call a carrier. `tests/no-send-without-yes.test.ts` holds that.
 */
import { ENV } from "./env";
import { readJson } from "./readJson";
import { withAccount } from "./db";
import { decrypt } from "./secrets";
import { channelByName, type ChannelPlugin } from "./channels";

export type OutFile = { filename: string; mime: string; content: Buffer };
export type Outgoing = {
  accountId: number; channel: string; to: string; subject?: string; body: string; fromName: string; fromLine?: string | null;
  /** Email only: copies, thread and unsubscribe headers, files. */
  cc?: string[]; headers?: Record<string, string>; attachments?: OutFile[];
  /** Messaging channels only: public addresses of pictures to send with the message. */
  mediaUrls?: string[];
};
export type CarrierResult = { ok: boolean; id?: string; error?: string; refusal?: boolean; /** Copies the mail server would not take. */ notCopied?: string[] };
export type Carrier = { name: string; send(m: Outgoing): Promise<CarrierResult> };

export const catcher: Carrier = {
  name: "catcher",
  async send(m) {
    const row = (await withAccount(m.accountId, (q) => q.query<{ id: number }>(
      `INSERT INTO outbox (account_id, channel, recipient, subject, body, carrier, cc, headers, attachments) VALUES ($1,$2,$3,$4,$5,'catcher',$6,$7,$8) RETURNING id`,
      [m.accountId, m.channel, m.to, m.subject ?? null, m.body, m.cc?.length ? m.cc : null, m.headers ? JSON.stringify(m.headers) : null,
        m.attachments?.length ? JSON.stringify(m.attachments.map((a) => ({ filename: a.filename, size: a.content.length }))) : null]))).rows[0];
    return { ok: true, id: `caught-${row.id}` };
  },
};

const liveEmail: Carrier = {
  name: "resend",
  async send(m) {
    const resp = await fetch("https://api.resend.com/emails", {
      method: "POST", signal: AbortSignal.timeout(30_000),
      headers: { authorization: `Bearer ${ENV.resendKey}`, "content-type": "application/json" },
      body: JSON.stringify({ from: `${m.fromName} <${ENV.fromEmail}>`, to: m.to, subject: m.subject ?? "", text: m.body, ...(m.cc?.length ? { cc: m.cc } : {}), ...(m.headers ? { headers: m.headers } : {}),
        ...(m.attachments?.length ? { attachments: m.attachments.map((a) => ({ filename: a.filename, content: a.content.toString("base64") })) } : {}) }),
    });
    const data = await readJson<{ id?: string }>(resp);
    // "OK" with an answer that cannot be read is not a known send: it is reported as a failure, and send-once keeps it from going again unasked.
    if (resp.ok && !data.notJson) return { ok: true, id: data.id };
    if (resp.ok) return { ok: false, error: data.message };
    return { ok: false, error: data.message || `HTTP ${resp.status}`, refusal: resp.status >= 400 && resp.status < 500 };
  },
};

/** The account's own mailbox, over SMTP. A 5xx answer from the server is a refusal; anything else is "no answer". */
function smtpCarrier(box: Record<string, any>): Carrier {
  return {
    name: "smtp",
    async send(m) {
      const nodemailer = (await import("nodemailer")).default;
      const transport = nodemailer.createTransport({ host: box.smtp_host, port: box.smtp_port, secure: !!box.smtp_secure, auth: { user: box.username, pass: decrypt(box.password_enc) }, connectionTimeout: 20_000, socketTimeout: 30_000, ...(ENV.smtpAllowPlainForTests ? { ignoreTLS: true } : { requireTLS: !box.smtp_secure }) });
      const { "Message-ID": messageId, "In-Reply-To": inReplyTo, References: references, ...rest } = m.headers ?? {};
      try {
        const info = await transport.sendMail({ from: { name: m.fromName, address: box.address }, to: m.to, cc: m.cc, subject: m.subject ?? "", text: m.body, messageId, inReplyTo, references, headers: rest,
          attachments: m.attachments?.map((a) => ({ filename: a.filename, content: a.content, contentType: a.mime })) });
        // A server may take the copies and refuse the customer. That is not a reply to the customer, and as the copies went it is not tried again.
        const notTaken = (info.rejected as Array<string | { address: string }>).map((r) => (typeof r === "string" ? r : r.address).toLowerCase());
        if (notTaken.includes(m.to.toLowerCase())) return { ok: false, error: `the mail server would not take ${m.to}, and only the copies went` };
        return { ok: true, id: info.messageId, ...(notTaken.length ? { notCopied: notTaken } : {}) };
      } catch (e) {
        const code = Number((e as { responseCode?: number }).responseCode);
        if (code >= 500 && code < 600) return { ok: false, error: (e as Error).message, refusal: true };
        throw e;
      } finally { transport.close(); }
    },
  };
}

/** A channel plug-in as a carrier. The catcher still stands in unless live sending is on and the plug-in's keys are set. */
function pluginCarrier(p: ChannelPlugin): Carrier {
  return {
    name: p.name === "text" ? "twilio" : p.name,
    async send(m) {
      if (!m.fromLine) return { ok: false, error: `this account has no ${p.label} line set`, refusal: true };
      return p.send({ to: m.to, from: m.fromLine, body: m.body, mediaUrls: m.mediaUrls, statusUrl: `${ENV.publicUrl.replace(/\/$/, "")}/api/inbound/channel/${p.name}` });
    },
  };
}

let forTests: Carrier | null = null;
/** Tests can put a fake carrier in (to count calls, or to fail). Pass null to take it out. */
export function setCarrierForTests(c: Carrier | null): void { forTests = c; }

/** Without the account: the choice by settings alone. Kept for the check that the catcher is the default. */
export function carrierFor(channel: string): Carrier {
  if (forTests) return forTests;
  if (!ENV.liveSend) return catcher;
  if (channel === "email") return ENV.resendKey && ENV.fromEmail ? liveEmail : catcher;
  const plugin = channelByName(channel);
  return plugin?.configured() ? pluginCarrier(plugin) : catcher;
}

/** The carrier for one account's message. An account with its own connected mailbox sends email through it. */
export async function carrierForAccount(accountId: number, channel: string): Promise<Carrier> {
  if (forTests) return forTests;
  if (!ENV.liveSend) return catcher;
  if (channel === "email") {
    const box = (await withAccount(accountId, (q) => q.query(`SELECT * FROM mailboxes WHERE active ORDER BY id LIMIT 1`))).rows[0];
    if (box) return smtpCarrier(box);
  }
  return carrierFor(channel);
}
