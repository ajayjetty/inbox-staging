/**
 * Carriers hand an approved message to the outside world. There are two kinds:
 *  - the catcher (the default): writes the message to the `outbox` table and nothing leaves the machine;
 *  - a live carrier: used only when INBOX_LIVE_SEND=yes and the builder's own keys are set.
 * Only sendDoor.ts may call a carrier. `tests/no-send-without-yes.test.ts` holds that.
 */
import { ENV } from "./env";
import { withAccount } from "./db";

export type Outgoing = { accountId: number; channel: "email" | "text"; to: string; subject?: string; body: string; fromName: string; fromLine?: string | null };
export type CarrierResult = { ok: boolean; id?: string; error?: string; refusal?: boolean };
export type Carrier = { name: string; send(m: Outgoing): Promise<CarrierResult> };

export const catcher: Carrier = {
  name: "catcher",
  async send(m) {
    const row = (await withAccount(m.accountId, (q) => q.query<{ id: number }>(
      `INSERT INTO outbox (account_id, channel, recipient, subject, body, carrier) VALUES ($1,$2,$3,$4,$5,'catcher') RETURNING id`,
      [m.accountId, m.channel, m.to, m.subject ?? null, m.body]))).rows[0];
    return { ok: true, id: `caught-${row.id}` };
  },
};

const liveEmail: Carrier = {
  name: "resend",
  async send(m) {
    const resp = await fetch("https://api.resend.com/emails", {
      method: "POST", signal: AbortSignal.timeout(30_000),
      headers: { authorization: `Bearer ${ENV.resendKey}`, "content-type": "application/json" },
      body: JSON.stringify({ from: `${m.fromName} <${ENV.fromEmail}>`, to: m.to, subject: m.subject ?? "", text: m.body }),
    });
    const data = (await resp.json().catch(() => ({}))) as { id?: string; message?: string };
    if (resp.ok) return { ok: true, id: data.id };
    return { ok: false, error: data.message || `HTTP ${resp.status}`, refusal: resp.status >= 400 && resp.status < 500 };
  },
};

const liveText: Carrier = {
  name: "twilio",
  async send(m) {
    if (!m.fromLine) return { ok: false, error: "this account has no text line set", refusal: true };
    const resp = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${ENV.twilioAccountSid}/Messages.json`, {
      method: "POST", signal: AbortSignal.timeout(30_000),
      headers: { authorization: `Basic ${Buffer.from(`${ENV.twilioAccountSid}:${ENV.twilioAuthToken}`).toString("base64")}`, "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ To: m.to, From: m.fromLine, Body: m.body }).toString(),
    });
    const data = (await resp.json().catch(() => ({}))) as { sid?: string; message?: string };
    if (resp.ok) return { ok: true, id: data.sid };
    return { ok: false, error: data.message || `HTTP ${resp.status}`, refusal: resp.status >= 400 && resp.status < 500 };
  },
};

let forTests: Carrier | null = null;
/** Tests can put a fake carrier in (to count calls, or to fail). Pass null to take it out. */
export function setCarrierForTests(c: Carrier | null): void { forTests = c; }

export function carrierFor(channel: "email" | "text"): Carrier {
  if (forTests) return forTests;
  if (!ENV.liveSend) return catcher;
  if (channel === "email") return ENV.resendKey && ENV.fromEmail ? liveEmail : catcher;
  return ENV.twilioAccountSid && ENV.twilioAuthToken ? liveText : catcher;
}
