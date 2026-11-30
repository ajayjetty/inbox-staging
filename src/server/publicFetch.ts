/**
 * Fetch an address somebody typed in. The check on where it points is made on the address the connection is really
 * opened to. Checking the name first and fetching by name afterwards leaves a gap: a host can answer the check with a
 * public address and the fetch with a private one. Redirects are never followed.
 */
import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import { Readable } from "node:stream";
import { ENV } from "./env";
import { isPublicIp } from "./imports";

type Lookup = (host: string) => Promise<string[]>;
type Init = { method?: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal; allowPrivate?: boolean; lookup?: Lookup };

const PRIVATE = "That address is on a private network, so it will not be called.";
const resolve: Lookup = async (host) => (await dns.promises.lookup(host, { all: true })).map((r) => r.address);

export async function publicFetch(to: string | URL, init: Init = {}): Promise<Response> {
  const url = new URL(to), allow = init.allowPrivate ?? ENV.allowPrivateTargetsForTests;
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("Only http and https addresses can be used.");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  // An address given as numbers is never looked up, so it is checked here.
  if (net.isIP(host) && !allow && !isPublicIp(host)) throw new Error(PRIVATE);
  const lookup: net.LookupFunction = (name, options, done) => {
    (init.lookup ?? resolve)(name).then((ips) => {
      const fail = (why: string) => done(new Error(why) as NodeJS.ErrnoException, "", 4);
      if (!ips.length) return fail("That host could not be found.");
      if (!allow && !ips.every(isPublicIp)) return fail(PRIVATE);
      const all = ips.map((address) => ({ address, family: net.isIP(address) }));
      if (options.all) (done as unknown as (e: null, a: typeof all) => void)(null, all); else done(null, all[0].address, all[0].family);
    }, (e) => done(e as NodeJS.ErrnoException, "", 4));
  };
  const headers = { ...init.headers, ...(init.body === undefined ? {} : { "content-length": String(Buffer.byteLength(init.body)) }) };
  const res = await new Promise<http.IncomingMessage>((ok, no) => {
    // No shared agent: a kept-open connection would skip the lookup, and with it the check.
    const req = (url.protocol === "https:" ? https : http).request(url, { method: init.method ?? "GET", headers, lookup, agent: false, signal: init.signal }, ok);
    req.on("error", no);
    req.end(init.body);
  });
  const out = new Headers();
  for (const [k, v] of Object.entries(res.headers)) for (const one of Array.isArray(v) ? v : [v]) if (one !== undefined) out.append(k, one);
  const status = res.statusCode ?? 502, empty = status === 204 || status === 205 || status === 304;
  if (empty) res.resume();
  return new Response(empty ? null : (Readable.toWeb(res) as unknown as ReadableStream<Uint8Array>), { status, headers: out });
}
