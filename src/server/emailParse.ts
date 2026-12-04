/**
 * Reading an email safely: a cleaned copy of its HTML for display, the customer's own words without the quoted
 * thread and signature below them, the subject without "Re:", and the signs of a mail loop.
 */
import { Parser } from "htmlparser2";

const KEEP = new Set(["p", "br", "div", "span", "b", "strong", "i", "em", "u", "s", "ul", "ol", "li", "blockquote", "pre", "code", "h1", "h2", "h3", "h4", "h5", "h6", "table", "thead", "tbody", "tr", "td", "th", "a", "hr", "small", "sub", "sup"]);
/** Tags whose whole content is dropped, not just the tag. */
const DROP_WHOLE = new Set(["script", "style", "iframe", "object", "embed", "svg", "math", "form", "head", "title", "noscript", "template", "link", "meta", "base", "frame", "frameset", "applet", "audio", "video", "canvas", "select", "textarea", "button", "input"]);
const VOID = new Set(["br", "hr"]);
const esc = (t: string): string => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/** A link is kept only when it plainly goes to the web or to an email address. */
export function safeHref(raw: string | undefined): string | null {
  const v = String(raw ?? "").replace(/[\u0000- \u007f-\u009f]+/g, "").trim();
  return /^(https?:\/\/|mailto:)/i.test(v) ? v : null;
}

/**
 * A cleaned copy of an email's HTML. Only a short list of harmless tags survives, with no attributes at all except
 * a checked link address. Scripts, styles, forms and frames are dropped with their content. Pictures are replaced
 * by a word, so opening a mail never calls out to anyone's server (no tracking pixels).
 */
export function sanitizeHtml(html: string): string {
  const out: string[] = [], open: string[] = [];
  let dropDepth = 0;
  const parser = new Parser({
    onopentag(name, attrs) {
      // The parser reports a close for every tag it opens, empty ones included, so the count stays level.
      if (dropDepth) { dropDepth++; return; }
      if (DROP_WHOLE.has(name)) { dropDepth = 1; return; }
      if (name === "img") { out.push(esc(`[picture${attrs.alt ? `: ${attrs.alt.slice(0, 80)}` : ""}]`)); return; }
      if (!KEEP.has(name)) return;
      if (name === "a") {
        const href = safeHref(attrs.href);
        out.push(href ? `<a href="${esc(href)}" rel="noopener noreferrer nofollow" target="_blank">` : "<a>");
      } else out.push(`<${name}>`);
      if (!VOID.has(name)) open.push(name);
    },
    ontext(text) { if (!dropDepth) out.push(esc(text)); },
    onclosetag(name) {
      if (dropDepth) { dropDepth--; return; }
      if (!KEEP.has(name) || VOID.has(name)) return;
      const at = open.lastIndexOf(name);
      if (at < 0) return;
      // Close anything left open inside it, so the output is always well nested.
      while (open.length > at) out.push(`</${open.pop()}>`);
    },
  }, { decodeEntities: true, lowerCaseTags: true, lowerCaseAttributeNames: true });
  parser.write(String(html ?? "").slice(0, 500_000));
  parser.end();
  while (open.length) out.push(`</${open.pop()}>`);
  return out.join("");
}

const QUOTE_STARTS = [
  /^On .{5,200} wrote:\s*$/i,
  /^-{2,}\s*(Original Message|Forwarded message)\s*-{2,}\s*$/i,
  /^_{5,}\s*$/,
  /^(From|Von|De):\s.+$/i,
  /^Le .{5,200} a écrit\s*:\s*$/i,
  /^Am .{5,200} schrieb .{1,200}:\s*$/i,
];
const SIGNATURE_STARTS = [/^-- ?$/, /^Sent from my (iPhone|iPad|Android|phone|mobile).*$/i, /^Get Outlook for .*$/i];

const isSignature = (line: string): boolean => SIGNATURE_STARTS.some((r) => r.test(line.replace(/\s+$/, " ").trimStart()) || r.test(line.trim()));

/** Did the customer write between or below the ">" lines of a quoted thread? Then there is nothing to cut above them. */
function wroteBelowQuote(lines: string[], from: number): boolean {
  const quote = lines.findIndex((l, i) => i >= from && l.trim().startsWith(">"));
  if (quote < 0) return false;
  for (const l of lines.slice(quote)) {
    if (isSignature(l)) return false;
    if (l.trim() && !l.trim().startsWith(">") && !QUOTE_STARTS.some((r) => r.test(l.trim()))) return true;
  }
  return false;
}

/** The customer's own words: what is above the quoted thread and the signature. The rest is kept as `hidden`. */
export function trimQuoted(text: string): { visible: string; hidden: string } {
  const lines = String(text ?? "").replace(/\r\n/g, "\n").split("\n");
  let cut = lines.length;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if ((isSignature(lines[i]) || QUOTE_STARTS.some((r) => r.test(line))) && wroteBelowQuote(lines, i)) continue;
    if (isSignature(lines[i])) { cut = i; break; }
    if (QUOTE_STARTS.some((r) => r.test(line))) {
      // "From:" only starts a quoted header block when a header-looking line follows it.
      if (/^(From|Von|De):/i.test(line) && !/^(Sent|Date|To|Subject|Gesendet|An|Betreff|Envoyé|À|Objet):/i.test((lines[i + 1] ?? "").trim())) continue;
      cut = i; break;
    }
    // A block of ">" lines that runs to the end of the mail is the quoted thread.
    if (line.startsWith(">") && lines.slice(i).every((l) => !l.trim() || l.trim().startsWith(">"))) { cut = i; break; }
  }
  const visible = lines.slice(0, cut).join("\n").replace(/\n{3,}/g, "\n\n").trim();
  const hidden = lines.slice(cut).join("\n").trim();
  // A mail that is nothing but a quote or a signature keeps its whole text: better too much than an empty message.
  return visible ? { visible, hidden } : { visible: String(text ?? "").trim(), hidden: "" };
}

/** The subject without reply and forward marks, for matching one thread's mails. */
export function normalSubject(subject: string | null | undefined): string {
  let s = String(subject ?? "").trim();
  for (let i = 0; i < 10; i++) {
    const next = s.replace(/^\s*((re|fw|fwd|aw|wg|sv|tr|antw)\s*(\[\d+\])?\s*:\s*)/i, "");
    if (next === s) break;
    s = next;
  }
  return s.replace(/\s+/g, " ").trim().toLowerCase();
}

/** `<id@host>` values from a Message-ID, In-Reply-To or References header, in order. */
export function messageIds(v: unknown): string[] {
  const text = Array.isArray(v) ? v.join(" ") : String(v ?? "");
  const found = text.match(/<[^<>\s]{1,300}>/g);
  if (found) return [...new Set(found)];
  const bare = text.trim();
  return bare && !/\s/.test(bare) ? [`<${bare}>`] : [];
}

/** Attachments that are never kept: programs and scripts a person might run by mistake. */
const BLOCKED_EXT = /\.(exe|scr|bat|cmd|com|pif|msi|msp|jar|js|jse|vbs|vbe|wsf|wsh|ps1|psm1|lnk|hta|cpl|dll|reg|apk|app|dmg|iso|img|sh|command|docm|xlsm|pptm|dotm)$/i;
export const MAX_ATTACHMENT_BYTES = 10_000_000;
export const MAX_ATTACHMENTS = 10;
export function attachmentRefusal(a: { filename?: string | null; size: number }): string | null {
  const name = String(a.filename ?? "").trim();
  if (!name) return "it has no name";
  if (BLOCKED_EXT.test(name)) return "that kind of file can run as a program";
  if (a.size > MAX_ATTACHMENT_BYTES) return `it is over ${MAX_ATTACHMENT_BYTES / 1_000_000} MB`;
  if (a.size <= 0) return "it is empty";
  return null;
}
/** A file name that is safe to show and to save: no folders, no control characters. */
export function safeFilename(name: string): string {
  return String(name ?? "").replace(/[\u0000-\u001f\u007f"<>|:*?\\/]+/g, "_").replace(/^\.+/, "_").trim().slice(0, 120) || "file";
}
