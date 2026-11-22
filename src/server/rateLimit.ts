/** Limits on public addresses, kept in memory. Carried over from the parent engine's web chat limits. */
export type Limit = { perKey: number; windowMs: number };

/**
 * A limit per caller, so one stranger cannot flood an address. There is no cap per account: the owner's ruling is that
 * a business's chat is never closed for the day. `allow` answers yes or no; `onLimit` is told the first time a caller
 * reaches the limit in a window, so the business can be shown a warning.
 */
export function makeLimiter(limit: Limit | (() => Limit), onLimit?: (accountId: number) => void) {
  const keyHits = new Map<string, number[]>();
  const warned = new Set<string>();
  const now_ = () => (typeof limit === "function" ? limit() : limit);
  return {
    allow(key: string, accountId: number, now = Date.now()): boolean {
      const { perKey, windowMs } = now_();
      const k = `${key}|${accountId}`;
      const hits = (keyHits.get(k) ?? []).filter((t) => t > now - windowMs);
      if (hits.length >= perKey) {
        keyHits.set(k, hits);
        if (!warned.has(k)) { warned.add(k); onLimit?.(accountId); }
        return false;
      }
      warned.delete(k);
      hits.push(now);
      keyHits.set(k, hits);
      if (keyHits.size > 20_000) keyHits.clear();
      return true;
    },
    reset(): void { keyHits.clear(); warned.clear(); },
  };
}

const setting = (name: string, fallback: number): number => { const n = Number(process.env[name]); return Number.isInteger(n) && n > 0 ? n : fallback; };

export const LIMITS = {
  /** Operator settings: messages one caller may send in ten minutes, and enquiries one caller may send in an hour. */
  get chat(): Limit { return { perKey: setting("INBOX_LIMIT_CHAT_PER_10_MIN", 15), windowMs: 10 * 60_000 }; },
  chatRead: { perKey: 400, windowMs: 10 * 60_000 },
  get enquiry(): Limit { return { perKey: setting("INBOX_LIMIT_ENQUIRY_PER_HOUR", 5), windowMs: 60 * 60_000 }; },
  inbound: { perKey: 60, windowMs: 60_000 },
  login: { perKey: 10, windowMs: 10 * 60_000 },
};
