/**
 * The one place settings and the builder's own keys are read. Copy `.env.example` to `.env` and fill in what you have.
 * With nothing set, Inbox runs with the stand-in model and the local catcher: no key, no network, nothing real is sent.
 */
import { existsSync, readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";

function loadDotEnv(path = ".env"): void {
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (!m || line.trim().startsWith("#")) continue;
    if (process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["'](.*)["']$/, "$1");
  }
}
loadDotEnv();

const e = (k: string): string => (process.env[k] ?? "").trim();

export const ENV = {
  get port(): number { return Number(e("PORT")) || 4100; },
  /** "json" for one JSON object per log line. Anything else: plain lines. Both are scrubbed of personal data. */
  get logFormat(): string { return e("INBOX_LOG"); },
  /** The key a monitoring tool sends to read /metrics. With none set, /metrics does not exist. */
  get metricsToken(): string { return e("INBOX_METRICS_TOKEN"); },
  /** The address to listen on. This machine only by default; a container sets 0.0.0.0. */
  get host(): string { return e("INBOX_HOST") || "127.0.0.1"; },
  /**
   * How many proxies stand between the internet and this server (0, the default, means none: the caller's address is
   * taken from the connection itself and any X-Forwarded-For header is ignored). Set it to exactly the number you
   * run, never higher: each extra one lets a caller choose the address the limits see.
   */
  get trustProxy(): number { const n = Number(e("INBOX_TRUST_PROXY")); return Number.isInteger(n) && n > 0 && n <= 5 ? n : 0; },
  /** Where the database files live. Empty means in memory (tests). */
  get dataDir(): string { return e("INBOX_DATA_DIR"); },
  /** A Postgres server to use in place of the built-in database, for example postgres://inbox:password@db:5432/inbox. */
  get databaseUrl(): string { return e("DATABASE_URL"); },
  get databasePool(): number { return Math.min(50, Math.max(2, Number(e("DATABASE_POOL")) || 10)); },
  /**
   * Reasons not to start, for a server that keeps its data (a data folder or a Postgres server). The demo and the
   * tests keep nothing, so they are let through.
   */
  startProblems(demo: boolean): string[] {
    const out: string[] = [], keeps = !!(e("INBOX_DATA_DIR") || e("DATABASE_URL"));
    if (demo || !keeps) return out;
    const secret = e("INBOX_SECRET");
    if (!secret) out.push("INBOX_SECRET is not set. It protects stored keys, sessions and signed links, and it must stay the same across restarts. Set it to a long random value (for example: openssl rand -hex 32) and keep it somewhere safe.");
    else if (secret.length < 24) out.push("INBOX_SECRET is too short. Use at least 24 characters of random text.");
    else if (/^demo-only|not-for-real-use|change-?me|secret$/i.test(secret)) out.push("INBOX_SECRET is a placeholder. Set your own long random value.");
    if (e("INBOX_LIVE_SEND") === "yes" && !/^https:\/\//.test(e("INBOX_PUBLIC_URL"))) out.push("INBOX_LIVE_SEND is on but INBOX_PUBLIC_URL is not an https address. Links in outgoing mail (unsubscribe, pictures) would point at the wrong place. Set INBOX_PUBLIC_URL to the address people reach this server at.");
    return out;
  },
  /** Signs sessions, forwarding addresses and inbound mail. The demo makes one up per run if unset. */
  get secret(): string { return e("INBOX_SECRET") || (process.env.INBOX_SECRET = randomBytes(24).toString("hex")); },
  /** The domain of the forwarding addresses, e.g. in.example.com. */
  get inboundEmailDomain(): string { return e("INBOUND_EMAIL_DOMAIN") || "in.example.com"; },
  /** The model. No key means the stand-in model answers. */
  get anthropicKey(): string { return e("ANTHROPIC_API_KEY"); },
  get model(): string { return e("INBOX_MODEL") || "claude-haiku-5-5"; },
  /**
   * A second way to reach a model: any server that speaks the "chat completions" shape. That covers several vendors
   * and local model servers. Set the address; the key is optional (a local server needs none).
   */
  get openaiCompatUrl(): string { return e("MODEL_BASE_URL").replace(/\/+$/, ""); },
  get openaiCompatKey(): string { return e("MODEL_API_KEY"); },
  /** Which one to use when both are set: "anthropic" or "compatible". */
  get modelProvider(): "anthropic" | "compatible" | "stand-in" {
    const want = e("INBOX_MODEL_PROVIDER");
    if (want === "compatible" && e("MODEL_BASE_URL")) return "compatible";
    if (want === "anthropic" && e("ANTHROPIC_API_KEY")) return "anthropic";
    if (e("ANTHROPIC_API_KEY")) return "anthropic";
    if (e("MODEL_BASE_URL")) return "compatible";
    return "stand-in";
  },
  /** Optional meaning search: a server that speaks the "embeddings" shape. Without it, search is by words. */
  get embeddingsUrl(): string { return e("EMBEDDINGS_BASE_URL").replace(/\/+$/, ""); },
  get embeddingsKey(): string { return e("EMBEDDINGS_API_KEY"); },
  get embeddingsModel(): string { return e("EMBEDDINGS_MODEL") || "text-embedding-3-small"; },
  /** How alike a question and a passage must be (cosine, 0 to 1) to count as an answer by meaning. Depends on the model. */
  get embeddingsMin(): number { const n = Number(e("EMBEDDINGS_MIN")); return n > 0 && n < 1 ? n : 0.6; },
  /**
   * What your model vendor charges you, per million tokens, in your own currency. Inbox ships with no prices: set
   * these from your own bill and the reports show cost. Unset, they show token counts only.
   */
  get priceInPerMillion(): number | null { const n = Number(e("INBOX_PRICE_IN_PER_MTOK")); return e("INBOX_PRICE_IN_PER_MTOK") && n >= 0 ? n : null; },
  get priceOutPerMillion(): number | null { const n = Number(e("INBOX_PRICE_OUT_PER_MTOK")); return e("INBOX_PRICE_OUT_PER_MTOK") && n >= 0 ? n : null; },
  /** Text provider (Twilio shape). The token checks the signature on inbound texts. */
  get twilioAccountSid(): string { return e("TWILIO_ACCOUNT_SID"); },
  get twilioAuthToken(): string { return e("TWILIO_AUTH_TOKEN"); },
  /** Mail provider (Resend shape). */
  get resendKey(): string { return e("RESEND_API_KEY"); },
  get fromEmail(): string { return e("INBOX_FROM_EMAIL"); },
  /**
   * Real sending is OFF unless this is exactly "yes" AND the provider keys are set.
   * Off means every approved message lands in the local catcher and nothing leaves the machine.
   */
  get liveSend(): boolean { return e("INBOX_LIVE_SEND") === "yes"; },
  /** Tests only: let a connector or webhook address be on this machine. Never set this for real use. */
  get allowPrivateTargetsForTests(): boolean { return e("INBOX_TEST_PRIVATE_TARGETS") === "yes"; },
  /** Tests only: talk to a local mail server that has no encryption. Never set this for a real mailbox. */
  get smtpAllowPlainForTests(): boolean { return e("INBOX_TEST_PLAIN_MAIL") === "yes"; },
  /** The public address of this install, used to check the text provider's signature. */
  get publicUrl(): string { return e("INBOX_PUBLIC_URL") || `http://localhost:${Number(e("PORT")) || 4100}`; },
};
