/** Per-account desk settings: time zone, opening hours, holidays, reply and resolve targets, escalation, satisfaction. */
import { withAccount, type Q } from "./db";
import { cleanHours, isZone, safeZone, type Schedule } from "./hours";

/** A setting that cannot be saved as given. Nothing is saved, and the person is told why. */
export class BadSetting extends Error {}
import { validQuiet } from "./texting";

export type DeskSettings = Schedule & { firstReplyMinutes: number | null; resolveMinutes: number | null; warnFraction: number; escalateAfterMinutes: number | null; askSatisfaction: boolean; undoSeconds: number; quietStart: string | null; quietEnd: string | null };
export const DEFAULTS: DeskSettings = { timezone: "UTC", hours: null, holidays: [], firstReplyMinutes: null, resolveMinutes: null, warnFraction: 0.8, escalateAfterMinutes: null, askSatisfaction: false, undoSeconds: 0, quietStart: null, quietEnd: null };

export async function settingsIn(q: Q): Promise<DeskSettings> {
  const r = (await q.query(`SELECT * FROM account_settings LIMIT 1`)).rows[0];
  if (!r) return { ...DEFAULTS };
  return { timezone: safeZone(r.timezone), hours: cleanHours(r.hours), holidays: r.holidays ?? [], firstReplyMinutes: r.first_reply_minutes, resolveMinutes: r.resolve_minutes, warnFraction: Number(r.warn_fraction) || 0.8, escalateAfterMinutes: r.escalate_after_minutes, askSatisfaction: !!r.ask_satisfaction, undoSeconds: Number(r.undo_seconds) || 0, quietStart: r.quiet_start ?? null, quietEnd: r.quiet_end ?? null };
}
export const settingsOf = (accountId: number): Promise<DeskSettings> => withAccount(accountId, settingsIn);

const minutes = (v: unknown): number | null => { const n = Math.round(Number(v)); return Number.isFinite(n) && n > 0 && n <= 60 * 24 * 365 ? n : null; };

export async function saveSettings(accountId: number, input: Record<string, unknown>): Promise<DeskSettings> {
  const tz = typeof input.timezone === "string" ? input.timezone.trim() : "UTC";
  if (!isZone(tz)) throw new BadSetting(`"${tz.slice(0, 60)}" is not a time zone. Use a name like Europe/Lisbon.`);
  const holidays = (Array.isArray(input.holidays) ? input.holidays : []).map(String).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).slice(0, 400);
  const warn = Number(input.warnFraction);
  const quiet = validQuiet(input.quietStart, input.quietEnd);
  await withAccount(accountId, (q) => q.query(`
    INSERT INTO account_settings (account_id, timezone, hours, holidays, first_reply_minutes, resolve_minutes, warn_fraction, escalate_after_minutes, ask_satisfaction, undo_seconds, quiet_start, quiet_end)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
    ON CONFLICT (account_id) DO UPDATE SET timezone = excluded.timezone, hours = excluded.hours, holidays = excluded.holidays, first_reply_minutes = excluded.first_reply_minutes,
      resolve_minutes = excluded.resolve_minutes, warn_fraction = excluded.warn_fraction, escalate_after_minutes = excluded.escalate_after_minutes, ask_satisfaction = excluded.ask_satisfaction, undo_seconds = excluded.undo_seconds, quiet_start = excluded.quiet_start, quiet_end = excluded.quiet_end`,
    [accountId, tz, JSON.stringify(cleanHours(input.hours)), holidays, minutes(input.firstReplyMinutes), minutes(input.resolveMinutes), warn > 0 && warn < 1 ? warn : 0.8, minutes(input.escalateAfterMinutes), input.askSatisfaction === true, Math.max(0, Math.min(120, Math.round(Number(input.undoSeconds) || 0))), quiet ? String(input.quietStart) : null, quiet ? String(input.quietEnd) : null]));
  return settingsOf(accountId);
}
