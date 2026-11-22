/**
 * Business hours: when an account is open, in its own time zone, with holidays. Everything that waits "in business
 * time" (reply-time targets, escalation, the out-of-hours line) is worked out here. The clock is always passed in,
 * so tests use a fake one. Daylight saving changes are handled by working in real instants, not wall-clock sums.
 */
export const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;
export type Day = (typeof DAYS)[number];
/** Opening intervals per weekday, as local "HH:MM" pairs. A day with no entry is closed. */
export type Hours = Partial<Record<Day, Array<[string, string]>>>;
export type Schedule = { timezone: string; hours: Hours | null; holidays: string[] };

export function safeZone(tz: string | null | undefined): string {
  if (isZone(tz || "UTC")) return tz || "UTC";
  // Saving refuses a bad zone, so this is an old or hand-edited row. It is said in the log, not passed over.
  console.error(`[hours] "${String(tz).slice(0, 60)}" is not a time zone; using UTC`);
  return "UTC";
}
export function isZone(tz: string): boolean {
  try { new Intl.DateTimeFormat("en-US", { timeZone: tz }); return true; } catch (e) { return !(e instanceof RangeError); }
}

/** The wall-clock parts of an instant in a zone. */
export function localParts(at: Date, tz: string): { date: string; minutes: number; day: Day } {
  const f = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23", weekday: "short" });
  const p = Object.fromEntries(f.formatToParts(at).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute), day: p.weekday.toLowerCase().slice(0, 3) as Day };
}

/** The instant at which a zone's clock reads `date` `time`. On a day the clocks change it picks the first matching instant. */
export function zonedToUtc(date: string, time: string, tz: string): Date {
  const [y, mo, d] = date.split("-").map(Number), [h, mi] = time.split(":").map(Number);
  const want = Date.UTC(y, mo - 1, d, h, mi);
  let guess = want;
  for (let i = 0; i < 3; i++) {
    const p = localParts(new Date(guess), tz);
    const [py, pm, pd] = p.date.split("-").map(Number);
    const shown = Date.UTC(py, pm - 1, pd, Math.floor(p.minutes / 60), p.minutes % 60);
    if (shown === want) break;
    guess += want - shown;
  }
  return new Date(guess);
}

const nextDate = (date: string): string => { const [y, m, d] = date.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10); };
const weekdayOf = (date: string): Day => { const [y, m, d] = date.split("-").map(Number); return DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]; };
const validTime = (t: unknown): t is string => typeof t === "string" && /^([01]\d|2[0-3]):[0-5]\d$|^24:00$/.test(t);

/** Tidy hours that came from a form: bad or empty intervals are dropped. */
export function cleanHours(raw: unknown): Hours | null {
  if (!raw || typeof raw !== "object") return null;
  const out: Hours = {};
  for (const day of DAYS) {
    const list = (raw as Record<string, unknown>)[day];
    if (!Array.isArray(list)) continue;
    const ok = list.filter((iv): iv is [string, string] => Array.isArray(iv) && validTime(iv[0]) && validTime(iv[1]) && iv[0] < iv[1]).map((iv) => [iv[0], iv[1]] as [string, string]).sort();
    if (ok.length) out[day] = ok;
  }
  return Object.keys(out).length ? out : null;
}

/** The open stretches of one local date, as real instants. */
function openOn(date: string, s: Schedule): Array<[number, number]> {
  if (!s.hours || s.holidays.includes(date)) return [];
  return (s.hours[weekdayOf(date)] ?? []).map(([from, to]) => {
    const end = to === "24:00" ? zonedToUtc(nextDate(date), "00:00", s.timezone) : zonedToUtc(date, to, s.timezone);
    return [zonedToUtc(date, from, s.timezone).getTime(), end.getTime()] as [number, number];
  });
}

/** With no hours set, an account counts as always open: every minute is business time. */
export const alwaysOpen = (s: Schedule): boolean => !s.hours;

export function isOpen(s: Schedule, at: Date): boolean {
  if (alwaysOpen(s)) return true;
  const t = at.getTime();
  return openOn(localParts(at, s.timezone).date, s).some(([a, b]) => t >= a && t < b);
}

/** Business milliseconds between two instants. */
export function businessMsBetween(s: Schedule, from: Date, to: Date): number {
  const a = from.getTime(), b = to.getTime();
  if (b <= a) return 0;
  if (alwaysOpen(s)) return b - a;
  let total = 0, date = localParts(from, s.timezone).date;
  const last = localParts(to, s.timezone).date;
  for (let i = 0; i < 3700; i++) {
    for (const [x, y] of openOn(date, s)) total += Math.max(0, Math.min(y, b) - Math.max(x, a));
    if (date >= last) break;
    date = nextDate(date);
  }
  return total;
}

/** The instant that is `ms` of business time after `from`. Null if the account never opens again within ten years. */
export function addBusinessMs(s: Schedule, from: Date, ms: number): Date | null {
  if (alwaysOpen(s)) return new Date(from.getTime() + ms);
  let left = ms, date = localParts(from, s.timezone).date;
  const start = from.getTime();
  for (let i = 0; i < 3700; i++) {
    for (const [x, y] of openOn(date, s)) {
      const a = Math.max(x, start);
      if (y <= a) continue;
      if (y - a >= left) return new Date(a + left);
      left -= y - a;
    }
    date = nextDate(date);
  }
  return null;
}

/** When the account next opens, at or after `at`. Null when it is open now, or never opens. */
export function nextOpening(s: Schedule, at: Date): Date | null {
  if (isOpen(s, at)) return null;
  let date = localParts(at, s.timezone).date;
  for (let i = 0; i < 400; i++) {
    for (const [x] of openOn(date, s)) if (x > at.getTime()) return new Date(x);
    date = nextDate(date);
  }
  return null;
}

/** "Tuesday at 10:00", in the account's own zone, for a line a customer reads. */
export function sayWhen(at: Date, tz: string, now: Date): string {
  const day = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "long" }).format(at);
  const time = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(at);
  const today = localParts(now, tz).date, that = localParts(at, tz).date;
  const which = that === today ? "today" : that === nextDate(today) ? "tomorrow" : `on ${day}`;
  return `${which} at ${time}`;
}
