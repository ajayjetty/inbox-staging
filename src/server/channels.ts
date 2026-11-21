/**
 * The channel plug-in shape. A messaging channel is four things: check that a request really came from the
 * provider, read what it says (messages in, delivery updates), send one message, and say what to answer the provider.
 * Everything else is shared and cannot be skipped by a plug-in: filing, opt-outs, the record of agreement, the send
 * door, send-once and the audit trail all sit above this shape.
 *
 * Two plug-ins ship: `text` (the Twilio shape) and `whatsapp` (the WhatsApp Cloud API shape). A third, made up for
 * the tests, shows a whole plug-in in about twenty lines: see "chirp" in tests/channels.test.ts.
 */
import crypto from "node:crypto";
import { ENV } from "./env";
import { readJson } from "./readJson";

export type ProviderRequest = { url: string; method: string; headers: Record<string, unknown>; rawBody: Buffer; body: any; query: Record<string, unknown> };
export type Media = { url: string; type: string };
export type InboundMessage = { line: string; from: string; body: string; id?: string; media?: Media[]; name?: string };
export type StatusUpdate = { providerId: string; status: "sent" | "delivered" | "read" | "failed"; note?: string; line?: string };
export type OutMessage = { to: string; from: string; body: string; mediaUrls?: string[]; statusUrl?: string };
export type SendOutcome = { ok: boolean; id?: string; error?: string; refusal?: boolean };

export type ChannelPlugin = {
  /** The name stored on conversations: lower-case letters, digits and underscores. */
  name: string;
  /** What people see. */
  label: string;
  /** What an address on this channel is. A phone channel shares the phone opt-out; a handle channel keeps its own. */
  addressKind: "phone" | "handle";
  /** Some providers only allow a free reply within so many hours of the customer's last message. */
  replyWindowHours?: number;
  /** How many pictures one message may carry out, and the hosts inbound pictures may be linked from. */
  maxMedia?: number;
  mediaHosts?: string[];
  /** True when the builder's keys for live sending are set. */
  configured(): boolean;
  /** Did this request really come from the provider? Nothing is read from a request that fails this. */
  verify(req: ProviderRequest): { ok: boolean; reason?: string };
  /** Some providers check a new address with a GET first. Return the text to answer with, or null to refuse. */
  challenge?(req: ProviderRequest): string | null;
  /** Read the request. One request may carry several messages and several delivery updates. */
  parse(req: ProviderRequest): { messages: InboundMessage[]; statuses: StatusUpdate[] };
  /** Send one message to one person. Only the send door calls this. */
  send(m: OutMessage): Promise<SendOutcome>;
  /** What to answer the provider after a request was taken. Never a message to the customer. */
  answer: { type: string; body: string };
};

const plugins = new Map<string, ChannelPlugin>();
export function registerChannel(p: ChannelPlugin): void {
  if (!/^[a-z][a-z0-9_]{1,19}$/.test(p.name) || p.name === "web" || p.name === "email") throw new Error(`"${p.name}" cannot be a channel name`);
  plugins.set(p.name, p);
}
export function unregisterChannel(name: string): void { plugins.delete(name); }
export const channelByName = (name: string): ChannelPlugin | null => plugins.get(name) ?? null;
export const channelNames = (): string[] => [...plugins.keys()];
export const channelLabel = (name: string): string => (name === "web" ? "Website chat" : name === "email" ? "Email" : plugins.get(name)?.label ?? name);

const header = (req: ProviderRequest, name: string): string => { const v = req.headers[name.toLowerCase()]; return typeof v === "string" ? v : Array.isArray(v) ? String(v[0] ?? "") : ""; };
const same = (a: string, b: string): boolean => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
const str = (v: unknown, max: number): string => (typeof v === "string" ? v.replace(/[\u0000-\u0008\u000b-\u001f]/g, "").trim().slice(0, max) : "");

/** The text carrier's signature (Twilio's scheme): HMAC-SHA1 of the full address plus each field name and value, sorted. */
export function textSignature(url: string, params: Record<string, string>, token: string): string {
  const data = Object.keys(params).sort().reduce((acc, k) => acc + k + params[k], url);
  return crypto.createHmac("sha1", token).update(Buffer.from(data, "utf8")).digest("base64");
}
export function textSignatureOk(url: string, params: Record<string, string>, given: unknown, token = ENV.twilioAuthToken): { ok: boolean; reason?: string } {
  if (!token) return { ok: false, reason: "TWILIO_AUTH_TOKEN is not set, so no inbound text can be trusted" };
  if (typeof given !== "string" || !given) return { ok: false, reason: "no signature on the request" };
  return same(given, textSignature(url, params, token)) ? { ok: true } : { ok: false, reason: "the signature did not match" };
}

const TEXT_STATUS: Record<string, StatusUpdate["status"]> = { queued: "sent", accepted: "sent", sending: "sent", sent: "sent", delivered: "delivered", read: "read", undelivered: "failed", failed: "failed" };

/** Text messages, in the shape Twilio speaks. Carried over from the parent engine's inbound text handler. */
export const textChannel: ChannelPlugin = {
  name: "text", label: "Text", addressKind: "phone", maxMedia: 3, mediaHosts: ["api.twilio.com"],
  configured: () => !!(ENV.twilioAccountSid && ENV.twilioAuthToken),
  // Always refused when the signature cannot be checked. There is no "allowed outside production".
  verify: (req) => textSignatureOk(req.url, (req.body ?? {}) as Record<string, string>, header(req, "x-twilio-signature")),
  parse(req) {
    const p = (req.body ?? {}) as Record<string, string>;
    // A delivery update carries a status and no words.
    if (p.MessageStatus || p.SmsStatus && !p.Body && !Number(p.NumMedia)) {
      const status = TEXT_STATUS[String(p.MessageStatus || p.SmsStatus).toLowerCase()];
      return { messages: [], statuses: status && p.MessageSid ? [{ providerId: str(p.MessageSid, 64), status, line: str(p.From, 40), ...(p.ErrorCode ? { note: `carrier error ${str(p.ErrorCode, 20)}` } : {}) }] : [] };
    }
    const from = str(p.From, 40), line = str(p.To, 40), body = str(p.Body, 2000);
    const media: Media[] = [];
    for (let i = 0; i < Math.min(Number(p.NumMedia) || 0, 10); i++) { const url = str(p[`MediaUrl${i}`], 500), type = str(p[`MediaContentType${i}`], 80); if (url) media.push({ url, type }); }
    if (!from || !line || (!body && !media.length)) return { messages: [], statuses: [] };
    return { messages: [{ line, from, body: body || "(a picture, no words)", id: str(p.MessageSid, 64) || undefined, ...(media.length ? { media } : {}) }], statuses: [] };
  },
  async send(m) {
    const params = new URLSearchParams({ To: m.to, From: m.from, Body: m.body });
    for (const u of m.mediaUrls ?? []) params.append("MediaUrl", u);
    if (m.statusUrl) params.set("StatusCallback", m.statusUrl);
    const resp = await fetch(`${process.env.TWILIO_API_BASE || "https://api.twilio.com"}/2010-04-01/Accounts/${ENV.twilioAccountSid}/Messages.json`, {
      method: "POST", signal: AbortSignal.timeout(30_000),
      headers: { authorization: `Basic ${Buffer.from(`${ENV.twilioAccountSid}:${ENV.twilioAuthToken}`).toString("base64")}`, "content-type": "application/x-www-form-urlencoded" },
      body: params.toString(),
    });
    const data = await readJson<{ sid?: string }>(resp);
    if (resp.ok && !data.notJson) return { ok: true, id: data.sid };
    if (resp.ok) return { ok: false, error: data.message };
    return { ok: false, error: data.message || `HTTP ${resp.status}`, refusal: resp.status >= 400 && resp.status < 500 };
  },
  answer: { type: "text/xml", body: "<Response></Response>" },
};

const wa = { secret: () => String(process.env.WHATSAPP_APP_SECRET ?? "").trim(), verifyToken: () => String(process.env.WHATSAPP_VERIFY_TOKEN ?? "").trim(), token: () => String(process.env.WHATSAPP_TOKEN ?? "").trim(), phoneId: () => String(process.env.WHATSAPP_PHONE_ID ?? "").trim(), base: () => String(process.env.WHATSAPP_API_BASE || "https://graph.facebook.com/v20.0").replace(/\/+$/, "") };

/**
 * WhatsApp, in the shape of the WhatsApp Cloud API. Written from the provider's published request and reply shapes
 * and tested against a fake provider only; check the provider's current documentation before using it for real.
 */
export const whatsappChannel: ChannelPlugin = {
  name: "whatsapp", label: "WhatsApp", addressKind: "phone", replyWindowHours: 24, maxMedia: 0,
  configured: () => !!(wa.token() && wa.phoneId() && wa.secret()),
  verify(req) {
    if (!wa.secret()) return { ok: false, reason: "WHATSAPP_APP_SECRET is not set, so no inbound message can be trusted" };
    const given = header(req, "x-hub-signature-256");
    if (!given) return { ok: false, reason: "no signature on the request" };
    const want = `sha256=${crypto.createHmac("sha256", wa.secret()).update(req.rawBody).digest("hex")}`;
    return same(given, want) ? { ok: true } : { ok: false, reason: "the signature did not match" };
  },
  challenge(req) {
    const q = req.query;
    return wa.verifyToken() && q["hub.mode"] === "subscribe" && q["hub.verify_token"] === wa.verifyToken() ? String(q["hub.challenge"] ?? "") : null;
  },
  parse(req) {
    const messages: InboundMessage[] = [], statuses: StatusUpdate[] = [];
    for (const entry of Array.isArray(req.body?.entry) ? req.body.entry : []) for (const change of Array.isArray(entry?.changes) ? entry.changes : []) {
      const v = change?.value ?? {}, line = str(v.metadata?.display_phone_number, 40);
      const names = new Map<string, string>((Array.isArray(v.contacts) ? v.contacts : []).map((c: any) => [String(c?.wa_id ?? ""), str(c?.profile?.name, 120)]));
      for (const m of Array.isArray(v.messages) ? v.messages : []) {
        const from = str(m?.from, 40);
        const body = m?.type === "text" ? str(m?.text?.body, 4000) : m?.type ? `(${str(m.type, 20)} message, not shown here)` : "";
        if (from && line && body) messages.push({ line, from: from.startsWith("+") ? from : `+${from}`, body, id: str(m?.id, 200) || undefined, ...(names.get(from) ? { name: names.get(from) } : {}) });
      }
      for (const s of Array.isArray(v.statuses) ? v.statuses : []) {
        const status = ({ sent: "sent", delivered: "delivered", read: "read", failed: "failed" } as const)[String(s?.status) as "sent"];
        if (status && s?.id) statuses.push({ providerId: str(s.id, 200), status, line, ...(s?.errors?.[0]?.title ? { note: str(s.errors[0].title, 200) } : {}) });
      }
    }
    return { messages, statuses };
  },
  async send(m) {
    const resp = await fetch(`${wa.base()}/${wa.phoneId()}/messages`, {
      method: "POST", signal: AbortSignal.timeout(30_000), headers: { authorization: `Bearer ${wa.token()}`, "content-type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", to: m.to.replace(/^\+/, ""), type: "text", text: { body: m.body } }),
    });
    const data = await readJson<{ messages?: Array<{ id?: string }>; error?: { message?: string } }>(resp);
    if (resp.ok && !data.notJson) return { ok: true, id: data.messages?.[0]?.id };
    if (resp.ok) return { ok: false, error: data.message };
    return { ok: false, error: data.error?.message || data.message || `HTTP ${resp.status}`, refusal: resp.status >= 400 && resp.status < 500 };
  },
  answer: { type: "text/plain", body: "ok" },
};

registerChannel(textChannel);
registerChannel(whatsappChannel);
