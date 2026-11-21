/** Limits on public addresses, kept in memory. Carried over from the parent engine's web chat limits. */
export type Limit = { perKey: number; windowMs: number; perAccountDay: number };

export function makeLimiter(limit: Limit) {
  const keyHits = new Map<string, number[]>();
  const dayHits = new Map<string, number>();
  return {
    allow(key: string, accountId: number, now = Date.now()): boolean {
      const dayKey = `${accountId}:${new Date(now).toISOString().slice(0, 10)}`;
      const day = dayHits.get(dayKey) ?? 0;
      if (day >= limit.perAccountDay) return false;
      const k = `${key}|${accountId}`;
      const hits = (keyHits.get(k) ?? []).filter((t) => t > now - limit.windowMs);
      if (hits.length >= limit.perKey) { keyHits.set(k, hits); return false; }
      hits.push(now);
      keyHits.set(k, hits);
      dayHits.set(dayKey, day + 1);
      if (keyHits.size > 20_000) keyHits.clear();
      return true;
    },
    reset(): void { keyHits.clear(); dayHits.clear(); },
  };
}

export const LIMITS = {
  chat: { perKey: 15, windowMs: 10 * 60_000, perAccountDay: 300 },
  enquiry: { perKey: 5, windowMs: 60 * 60_000, perAccountDay: 200 },
  inbound: { perKey: 60, windowMs: 60_000, perAccountDay: 5000 },
  login: { perKey: 10, windowMs: 10 * 60_000, perAccountDay: 100_000 },
} as const;
