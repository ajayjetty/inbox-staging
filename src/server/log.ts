/**
 * Logs with no personal data in them.
 *
 * Everything the server prints goes through `scrub`, which takes out email addresses, phone numbers, long runs of
 * digits and card numbers before a line is written. This is a net under the code, not a licence to log customer
 * text: nothing in the server logs message bodies on purpose. It catches the accident, such as a database error
 * that quotes the row it choked on.
 *
 * With INBOX_LOG=json each line is one JSON object (time, level, message), for a log collector. Request lines carry
 * the method, the route's pattern (never the address as typed, which can hold tokens), the status and the time taken.
 * They never carry the caller's address, a query string, a header or a body.
 */
import { redact } from "./privacy";

export function scrub(text: string): string {
  return redact(String(text)).text
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[email]")
    .replace(/\+\d[\d\s().-]{7,}\d/g, "[phone]")
    .replace(/\(?\b\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}\b/g, "[phone]")
    .replace(/\b\d{9,}\b/g, "[number]")
    .replace(/\b(ibx_\d+_)[A-Za-z0-9_-]{20,}/g, "$1[key]")
    .replace(/(postgres(?:ql)?:\/\/[^:\s/]+:)[^@\s]+@/g, "$1[password]@");
}

const say = (a: unknown): string => (a instanceof Error ? a.message : typeof a === "string" ? a : (() => { try { return JSON.stringify(a); } catch { return String(a); } })());
let installed: { log: typeof console.log; warn: typeof console.warn; error: typeof console.error } | null = null;

/** Make every console line from here on pass through `scrub`, and come out as JSON when asked. Safe to call twice. */
export function installLogScrubber(format: string = process.env.INBOX_LOG ?? ""): void {
  if (!installed) installed = { log: console.log.bind(console), warn: console.warn.bind(console), error: console.error.bind(console) };
  const real = installed;
  for (const level of ["log", "warn", "error"] as const) {
    console[level] = (...args: unknown[]) => {
      const msg = scrub(args.map(say).join(" "));
      real[level](format === "json" ? JSON.stringify({ t: new Date().toISOString(), level: level === "log" ? "info" : level, msg }) : msg);
    };
  }
}
export function removeLogScrubber(): void { if (installed) { console.log = installed.log; console.warn = installed.warn; console.error = installed.error; installed = null; } }

/** A line that is known to hold nothing personal (the start-up banner of the demo, say). It is not scrubbed. */
export const printPlain = (text: string): void => { process.stdout.write(text + "\n"); };
