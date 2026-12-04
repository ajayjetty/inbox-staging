/**
 * Bringing articles in: from Markdown, plain text and PDF files, and from a web page the builder owns.
 * An imported article arrives as a DRAFT, so a person reads it before the answerer may use it.
 */
import { publicFetch } from "./publicFetch";
import dns from "node:dns/promises";
import net from "node:net";
import { htmlToText } from "./emailAddress";
import { saveArticle } from "./knowledge";

export const MAX_IMPORT_BYTES = 2_000_000;
export type Imported = { title: string; body: string; source: string };

function titleFromName(name: string): string {
  return name.replace(/\.[a-z0-9]+$/i, "").replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 200) || "Imported article";
}

/** A bold or italic mark: it touches the words it wraps and stands at their edge. front_desk@shop.example and 2 * 3 * 4 hold none. */
const EMPHASIS = /(^|[^\p{L}\p{N}*_])(\*\*|__|\*|_)(?=\S)(.+?)(?<=\S)\2(?![\p{L}\p{N}])/gmu;

/** Markdown to the plain paragraphs the search reads. The first heading becomes the title. */
function fromMarkdown(name: string, text: string): Imported {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const h = lines.findIndex((l) => /^#{1,6}\s+\S/.test(l));
  const title = h >= 0 ? lines[h].replace(/^#{1,6}\s+/, "").replace(/#+\s*$/, "").trim() : titleFromName(name);
  if (h >= 0) lines.splice(h, 1);
  const body = lines.join("\n")
    .replace(/```[\s\S]*?```/g, (m) => m.replace(/```[a-z]*\n?/gi, ""))
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^#{1,6}\s+(.*)$/gm, "\n$1\n").replace(/^[ \t]*[-*+][ \t]+/gm, "- ").replace(/^[ \t]*>[ \t]?/gm, "")
    .replace(EMPHASIS, "$1$3").replace(EMPHASIS, "$1$3").replace(/`([^`]+)`/g, "$1")
    .replace(/\n{3,}/g, "\n\n").trim();
  return { title: title.slice(0, 200), body, source: `file: ${name}` };
}

function fromText(name: string, text: string): Imported {
  return { title: titleFromName(name), body: text.replace(/\r\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim(), source: `file: ${name}` };
}

async function fromPdf(name: string, bytes: Uint8Array): Promise<Imported> {
  const { extractText } = await import("unpdf");
  const { text } = await extractText(new Uint8Array(bytes), { mergePages: false });
  const body = (Array.isArray(text) ? text : [text]).map((p) => String(p).replace(/[ \t]+/g, " ").trim()).filter(Boolean).join("\n\n");
  if (!body) throw new Error("No text could be read from that PDF. A scanned PDF has pictures of words, not words.");
  return { title: titleFromName(name), body, source: `file: ${name}` };
}

/** Read one uploaded file by its kind. Anything else is refused. */
export async function readFile(name: string, bytes: Uint8Array): Promise<Imported> {
  if (bytes.byteLength > MAX_IMPORT_BYTES) throw new Error(`That file is too large. The limit is ${MAX_IMPORT_BYTES / 1_000_000} MB.`);
  const ext = (/\.([a-z0-9]+)$/i.exec(name)?.[1] ?? "").toLowerCase();
  if (ext === "pdf") return fromPdf(name, bytes);
  if (ext !== "md" && ext !== "markdown" && ext !== "txt") throw new Error("Only .md, .txt and .pdf files can be imported.");
  if (bytes.includes(0)) throw new Error("That file does not look like text.");
  const text = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  return ext === "txt" ? fromText(name, text) : fromMarkdown(name, text);
}

/** True for an address on the public internet. Loopback, private ranges, link-local and the like are not. */
export function isPublicIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
    if (a === 169 && b === 254) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && b === 168) return false;
    if (a === 100 && b >= 64 && b <= 127) return false;
    if (a === 192 && b === 0) return false;
    if (a === 198 && (b === 18 || b === 19)) return false;
    return true;
  }
  if (net.isIPv6(ip)) {
    const v = ip.toLowerCase();
    if (v === "::1" || v === "::") return false;
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(v);
    if (mapped) return isPublicIp(mapped[1]);
    // A network that turns IPv6 into IPv4 puts the real address at the end: it is that one that counts.
    const through = /^64:ff9b::([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(v);
    if (through) { const [a, b] = [parseInt(through[1], 16), parseInt(through[2], 16)]; return isPublicIp(`${a >> 8}.${a & 255}.${b >> 8}.${b & 255}`); }
    // The public internet is 2000::/3. Inside it, 2002: and 2001:0: carry an IPv4 address that could be private.
    return /^[23][0-9a-f]{3}:/.test(v) && !/^(2002:|2001:(0{1,4})?:)/.test(v);
  }
  return false;
}

/**
 * Check that an address the desk is asked to call is on the public internet, over http or https, with no login in
 * it. Used for anything a builder points the desk at: an import, an outside system, a webhook.
 */
export async function assertPublicUrl(raw: string, opts: { allowPrivateForTests?: boolean; lookup?: (host: string) => Promise<string[]> } = {}): Promise<URL> {
  let url: URL;
  try { url = new URL(raw); } catch { throw new Error("That is not a web address."); }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("Only http and https addresses can be used.");
  if (url.username || url.password) throw new Error("An address with a user name or password in it cannot be used.");
  if (opts.allowPrivateForTests) return url;
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const ips = net.isIP(host) ? [host] : await (opts.lookup ?? (async (h) => (await dns.lookup(h, { all: true })).map((r) => r.address)))(host).catch(() => [] as string[]);
  if (!ips.length) throw new Error("That host could not be found.");
  if (!ips.every(isPublicIp)) throw new Error("That address is on a private network, so it will not be called.");
  return url;
}

export type UrlOptions = { allowPrivateForTests?: boolean; lookup?: (host: string) => Promise<string[]>; fetchImpl?: typeof fetch };

/**
 * Fetch one page and turn it into an article. Refuses anything but http and https, refuses a host that resolves to
 * a private address (so the importer cannot be used to read the builder's own network), follows no redirects, and
 * stops at the size limit.
 */
export async function fromUrl(raw: string, opts: UrlOptions = {}): Promise<Imported> {
  let url: URL;
  try { url = new URL(raw); } catch { throw new Error("That is not a web address."); }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("Only http and https addresses can be imported.");
  if (url.username || url.password) throw new Error("An address with a user name or password in it cannot be imported.");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (!opts.allowPrivateForTests) {
    const ips = net.isIP(host) ? [host] : await (opts.lookup ?? (async (h) => (await dns.lookup(h, { all: true })).map((r) => r.address)))(host).catch(() => [] as string[]);
    if (!ips.length) throw new Error("That host could not be found.");
    if (!ips.every(isPublicIp)) throw new Error("That address is on a private network, so it was not fetched.");
  }
  const go = opts.fetchImpl ? (u: URL, i: Parameters<typeof publicFetch>[1]) => opts.fetchImpl!(u, { ...i, redirect: "manual" } as RequestInit) : publicFetch;
  const resp = await go(url, { allowPrivate: opts.allowPrivateForTests, lookup: opts.lookup, signal: AbortSignal.timeout(15_000), headers: { accept: "text/html,text/plain;q=0.9", "user-agent": "inbox-article-import" } });
  if (resp.status >= 300 && resp.status < 400) throw new Error("That address redirects somewhere else. Give the final address.");
  if (!resp.ok) throw new Error(`That page answered ${resp.status}.`);
  const type = (resp.headers.get("content-type") ?? "").toLowerCase();
  if (!/^text\/(html|plain|markdown)/.test(type)) throw new Error("That address is not a web page or a text file.");
  if (Number(resp.headers.get("content-length") ?? 0) > MAX_IMPORT_BYTES) throw new Error("That page is too large.");
  const reader = resp.body?.getReader();
  const chunks: Uint8Array[] = []; let size = 0;
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_IMPORT_BYTES) { await reader.cancel(); throw new Error("That page is too large."); }
    chunks.push(value);
  }
  const text = new TextDecoder().decode(Buffer.concat(chunks));
  if (!type.startsWith("text/html")) return { ...fromText(url.pathname.split("/").pop() || url.hostname, text), source: url.toString() };
  const title = htmlToText(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(text)?.[1] ?? "") || url.hostname;
  // Keep the main content when the page marks it; drop menus and footers.
  const main = /<(main|article)[^>]*>([\s\S]*?)<\/\1>/i.exec(text)?.[2] ?? /<body[^>]*>([\s\S]*?)<\/body>/i.exec(text)?.[1] ?? text;
  const body = htmlToText(main.replace(/<(nav|header|footer|aside|form|noscript|svg)[\s\S]*?<\/\1>/gi, ""));
  if (!body) throw new Error("No text was found on that page.");
  return { title: title.slice(0, 200), body, source: url.toString() };
}

export async function importArticle(accountId: number, imported: Imported, savedBy: string): Promise<number> {
  return saveArticle(accountId, { title: imported.title, body: imported.body, state: "draft", source: imported.source }, savedBy);
}
