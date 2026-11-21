/**
 * One spelling for a phone number (the international form, like +12025550143), so the same line always matches
 * itself however it was typed. Numbers from a carrier already arrive in that form. A number typed without a country
 * code is read as a number in the install's default country (INBOX_DEFAULT_COUNTRY, two letters, default US).
 */
import { parsePhoneNumberFromString, type CountryCode } from "libphonenumber-js";

export function defaultCountry(): CountryCode {
  const c = String(process.env.INBOX_DEFAULT_COUNTRY ?? "").trim().toUpperCase();
  return (/^[A-Z]{2}$/.test(c) ? c : "US") as CountryCode;
}

export function phoneKey(phone: string | null | undefined, country: CountryCode = defaultCountry()): string {
  const raw = String(phone ?? "").trim();
  if (!raw) return "";
  const digits = raw.replace(/[^0-9]/g, "");
  if (!digits) return "";
  // "00" is how many countries dial out; it means the same as "+".
  const text = raw.startsWith("00") && !raw.startsWith("000") ? `+${raw.slice(2)}` : raw;
  try {
    const p = parsePhoneNumberFromString(text, country);
    if (p?.isPossible()) return p.number;
  } catch { /* fall through to the plain reading */ }
  if (text.startsWith("+")) return `+${text.replace(/[^0-9]/g, "")}`;
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith("1")) return `+${digits}`;
  return `+${digits}`;
}

/** How a number reads to a person in its own country's style, for the screen. */
export function phoneForPeople(phone: string | null | undefined): string {
  const key = phoneKey(phone);
  try { return parsePhoneNumberFromString(key)?.formatInternational() ?? key; } catch { return key; }
}
/** The two-letter country of a number, when it can be told. */
export function phoneCountry(phone: string | null | undefined): string | null {
  try { return parsePhoneNumberFromString(phoneKey(phone))?.country ?? null; } catch { return null; }
}
