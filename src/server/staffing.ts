/**
 * Ticket volume and staffing: how many people are needed, and when.
 *
 * The forecast is the plainest one that can be checked: for each hour of the week, the average number of customer
 * messages in that hour over the last few full weeks, and the busiest of those weeks beside it. Its error is measured,
 * not claimed: the same method forecasts the last full week from the weeks before it, and the miss is shown.
 *
 * People needed per hour come from the Erlang C queue model, the standard one for staffing a contact centre. It needs
 * two numbers the desk cannot know, so the business gives them: how long one reply takes a person, and how fast
 * replies must start. Erlang C assumes messages arrive at random and are worked one at a time, first come first
 * served. Email and text can wait in a way a phone call cannot, so for them it errs on the side of more people.
 */
import { withAccount } from "./db";
import { isOpen, localParts, type Day } from "./hours";
import { settingsIn } from "./settings";

/** The chance that a message has to wait, with `people` working and `load` in Erlangs (arrivals per hour × hours each). */
export function erlangC(people: number, load: number): number {
  if (load <= 0) return 0;
  if (people <= load) return 1;
  // Erlang B by its recurrence, which stays stable for large numbers; Erlang C follows from it.
  let b = 1;
  for (let k = 1; k <= people; k++) b = (load * b) / (k + load * b);
  return (people * b) / (people - load * (1 - b));
}

/** The share of messages whose reply starts within `withinMin` minutes. */
export function serviceLevel(people: number, perHour: number, handleMin: number, withinMin: number): number {
  const load = (perHour * handleMin) / 60;
  if (load <= 0) return 1;
  if (people <= load) return 0;
  return 1 - erlangC(people, load) * Math.exp((-(people - load) * withinMin) / handleMin);
}

/** The fewest people who reach the target share, or null when even 500 cannot. No arrivals needs nobody. */
export function peopleNeeded(perHour: number, handleMin: number, withinMin: number, share: number): number | null {
  if (perHour <= 0) return 0;
  for (let n = Math.max(1, Math.ceil((perHour * handleMin) / 60)); n <= 500; n++) if (serviceLevel(n, perHour, handleMin, withinMin) >= share) return n;
  return null;
}

/** Per hour of the week, the average over the weeks given and the busiest of them. `weeks[w][slot]`, 168 slots from Monday 00:00. */
export function forecastOf(weeks: number[][]): Array<{ mean: number; busiest: number }> {
  return Array.from({ length: 168 }, (_, s) => {
    const xs = weeks.map((w) => w[s] ?? 0);
    return { mean: xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0, busiest: xs.length ? Math.max(...xs) : 0 };
  });
}

/** Weighted absolute error: how far off, summed over the hours, as a share of what really came. Null when nothing came. */
export function missOf(forecast: number[], actual: number[]): number | null {
  const total = actual.reduce((a, b) => a + b, 0);
  if (!total) return null;
  return forecast.reduce((sum, f, i) => sum + Math.abs(f - (actual[i] ?? 0)), 0) / total;
}

const WEEK: Day[] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const DAY_INDEX = Object.fromEntries(WEEK.map((d, i) => [d, i])) as Record<Day, number>;
const dayNumber = (date: string): number => Math.round(Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10)) / 86_400_000);

export type StaffingInput = { handleMin: number; withinMin: number; share: number; weeks: number; shrink: number };

/** Read and check what the business gives. Each value has a range, and none has a made-up default. */
export function staffingInput(raw: Record<string, unknown>): StaffingInput | { why: string } {
  const num = (k: string) => (raw[k] === undefined || raw[k] === "" ? NaN : Number(raw[k]));
  const handleMin = num("handle"), withinMin = num("within"), sharePct = num("share"), weeks = raw.weeks === undefined || raw.weeks === "" ? 8 : num("weeks"), shrinkPct = raw.shrink === undefined || raw.shrink === "" ? 0 : num("shrink");
  if (!(handleMin >= 0.5 && handleMin <= 240)) return { why: "Give how many minutes one reply takes a person, from 0.5 to 240." };
  if (!(withinMin >= 1 && withinMin <= 2880)) return { why: "Give within how many minutes a reply should start, from 1 to 2880." };
  if (!(sharePct >= 50 && sharePct <= 99)) return { why: "Give the share of messages that should meet that, from 50 to 99 per cent." };
  if (!(Number.isInteger(weeks) && weeks >= 2 && weeks <= 26)) return { why: "Use from 2 to 26 weeks of history." };
  if (!(shrinkPct >= 0 && shrinkPct <= 60)) return { why: "The share of paid time spent on other things is from 0 to 60 per cent." };
  return { handleMin, withinMin, share: sharePct / 100, weeks, shrink: shrinkPct / 100 };
}

/**
 * The staffing report for one account. Customer messages are counted by the hour they arrived in the account's
 * time zone, over the last `weeks` full weeks (Monday to Sunday) before this one. Junk is left out.
 */
export async function staffing(accountId: number, input: StaffingInput, now = new Date()) {
  return withAccount(accountId, async (q) => {
    const s = await settingsIn(q), tz = s.timezone;
    const today = localParts(now, tz), thisMonday = dayNumber(today.date) - DAY_INDEX[today.day];
    // One extra week, so the method can be checked on the last full week from the weeks before it.
    const span = input.weeks + 1;
    const since = new Date(now.getTime() - (span * 7 + 2) * 86_400_000);
    const rows = (await q.query<{ created_at: Date }>(`SELECT m.created_at FROM messages m JOIN conversations c ON c.id = m.conversation_id
      WHERE m.sender = 'customer' AND NOT c.junk AND m.created_at >= $1 AND m.created_at < $2`, [since, now])).rows;
    const counts = Array.from({ length: span }, () => new Array<number>(168).fill(0));
    let first: number | null = null;
    for (const r of rows) {
      const p = localParts(new Date(r.created_at), tz), day = dayNumber(p.date), back = Math.floor((thisMonday - 1 - day) / 7);
      if (back < 0 || back >= span) continue;
      counts[span - 1 - back][(day - (thisMonday - (back + 1) * 7)) * 24 + Math.floor(p.minutes / 60)]++;
      first = first == null ? day : Math.min(first, day);
    }
    // Weeks before the first message ever counted are not weeks of zero: they are weeks the desk did not exist.
    const firstWeek = first == null ? span : Math.max(0, span - 1 - Math.floor((thisMonday - 1 - first) / 7));
    const usable = counts.slice(firstWeek), recent = usable.slice(-input.weeks);
    const notes: string[] = [];
    if (recent.length < 2) {
      return { ok: false as const, why: `There are ${recent.length} full week${recent.length === 1 ? "" : "s"} of messages. A forecast needs at least 2.`, weeksUsed: recent.length };
    }
    const f = forecastOf(recent);
    // The check: the last full week, forecast from the weeks before it, against what came.
    const before = usable.slice(0, -1).slice(-input.weeks), last = usable[usable.length - 1];
    const check = before.length >= 2 ? (() => { const g = forecastOf(before).map((x) => x.mean); return { forecastTotal: Math.round(g.reduce((a, b) => a + b, 0)), actualTotal: last.reduce((a, b) => a + b, 0), miss: missOf(g, last), weeksUsed: before.length }; })() : null;
    if (!check) notes.push("There is not yet enough history to check the forecast against a week that has happened.");
    const mondayDate = new Date((thisMonday) * 86_400_000).toISOString().slice(0, 10);
    const slots = f.map((x, i) => {
      const day = WEEK[Math.floor(i / 24)], hour = i % 24;
      // Whether the desk is open in this hour, judged at its middle. The instant is built so its UTC clock reads the local time.
      const at = new Date(Date.UTC(+mondayDate.slice(0, 4), +mondayDate.slice(5, 7) - 1, +mondayDate.slice(8, 10) + Math.floor(i / 24), hour, 30));
      const open = s.hours ? isOpen({ ...s, timezone: "UTC", holidays: [] }, at) : true;
      return { day, hour, open, expected: Math.round(x.mean * 10) / 10, busiest: x.busiest, mean: x.mean, waiting: 0, waitingBusiest: 0, people: null as number | null, peopleBusiest: null as number | null };
    });
    // Messages that come while the desk is closed wait for it to open: they are added to the work of the first open hour.
    if (slots.some((x) => x.open)) for (let i = 0; i < 168; i++) if (!slots[i].open && (slots[i].mean > 0 || slots[i].busiest > 0)) {
      let k = (i + 1) % 168; while (!slots[k].open) k = (k + 1) % 168;
      slots[k].waiting += slots[i].mean; slots[k].waitingBusiest += slots[i].busiest;
    }
    const people = (perHour: number) => { const n = peopleNeeded(perHour, input.handleMin, input.withinMin, input.share); return n == null ? null : Math.ceil(n / (1 - input.shrink)); };
    for (const x of slots) if (x.open) { x.people = people(x.mean + x.waiting); x.peopleBusiest = people(x.busiest + x.waitingBusiest); }
    const shown = slots.map(({ mean: _m, waiting, waitingBusiest: _w, ...x }) => ({ ...x, waiting: Math.round(waiting * 10) / 10 }));
    const closedArrivals = slots.filter((x) => !x.open).reduce((a, x) => a + x.expected, 0);
    if (s.hours && closedArrivals > 0) notes.push(`About ${Math.round(closedArrivals)} messages a week arrive while the desk is closed. They wait for the next opening, and are counted in the first open hour's work.`);
    notes.push("Erlang C treats each message as worked one at a time, as they come. Email and text can wait in a way a call cannot, so for them it errs on the side of more people.");
    if (input.shrink > 0) notes.push(`People are raised by ${Math.round(input.shrink * 100)} per cent for time spent on other things.`);
    return { ok: true as const, timezone: tz, weeksUsed: recent.length, input, check, slots: shown, notes,
      peak: shown.reduce((m, x) => ((x.people ?? Infinity) > (m.people ?? -1) ? x : m), shown[0]),
      week: { expected: Math.round(shown.reduce((a, x) => a + x.expected, 0)), personHours: shown.filter((x) => x.open).reduce((a, x) => a + (x.people ?? 0), 0) } };
  });
}
