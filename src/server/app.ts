/** Puts the server together: body reading, the public and inbound addresses, the staff API, and the screens. */
import express, { type Express } from "express";
import { registerPublicApi } from "./publicApi";
import { ENV } from "./env";
import { withRequestId } from "./requestContext";
import { timingSafeEqual } from "node:crypto";
import { databaseOk, systemCounts } from "./health";
import { countRequest, metricsText } from "./metrics";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { registerApi } from "./api";
import { registerInbound } from "./inbound";

const here = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(here, "../../public");

export function buildApp(extra?: (app: Express) => void): Express {
  const app = express();
  app.disable("x-powered-by");
  // The caller's address is used for limits and for "allowed networks". Behind a proxy it must be read from the
  // header the proxy sets, and only as many hops back as there are proxies. See ENV.trustProxy.
  app.set("trust proxy", ENV.trustProxy || false);
  // One line and one count per request, when it has been answered: method, the route's pattern, status, time taken.
  // Never the address as typed (it can hold a token), the caller's address, a header or a body.
  app.use((req, res, next) => {
    const began = process.hrtime.bigint();
    res.on("finish", () => {
      const ms = Number(process.hrtime.bigint() - began) / 1e6;
      const route = typeof req.route?.path === "string" ? `${req.baseUrl ?? ""}${req.route.path}` : res.statusCode === 404 ? "unmatched" : res.statusCode >= 400 ? "refused" : "static";
      countRequest(req.method, route, res.statusCode, ms);
      if (ENV.logFormat === "json" && route !== "/health") console.log({ event: "request", method: req.method, route, status: res.statusCode, ms: Math.round(ms) });
    });
    next();
  });
  // Is the server up and can it reach its database? For a load balancer or a container's health check. Says nothing else.
  app.get("/health", async (_req, res) => {
    const ok = await databaseOk();
    res.status(ok ? 200 : 503).set("Cache-Control", "no-store").json({ ok });
  });
  // Numbers for a monitoring tool. Only with the key from INBOX_METRICS_TOKEN; with none set, there is no such address.
  app.get("/metrics", async (req, res) => {
    const want = ENV.metricsToken, given = /^Bearer\s+(\S+)$/i.exec(String(req.headers.authorization ?? ""))?.[1] ?? "";
    if (!want || given.length !== want.length || !timingSafeEqual(Buffer.from(given), Buffer.from(want))) return res.status(404).json({ error: "No such address." });
    res.set("Content-Type", "text/plain; version=0.0.4; charset=utf-8").set("Cache-Control", "no-store").send(metricsText(await systemCounts()));
  });
  app.use((_req, _res, next) => withRequestId(next));
  app.use((req, res, next) => {
    res.set("X-Content-Type-Options", "nosniff");
    res.set("Referrer-Policy", "same-origin");
    // No other site may put these pages in a frame (a hidden frame is how a click on "Send" could be stolen).
    // The public help page is the one page a business may want to show inside its own site.
    const help = req.path === "/help.html" || req.path === "/help";
    if (!help) res.set("X-Frame-Options", "DENY");
    // The desk runs only its own script files: text from a customer can never become running code, even if a
    // mistake elsewhere put it on the page as HTML. Pictures and anything else come from this server only, which
    // also stops a tracking picture in an email from loading.
    const desk = req.path === "/" || req.path === "/index.html";
    res.set("Content-Security-Policy", desk
      ? "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
      : help ? "object-src 'none'; base-uri 'none'" : "frame-ancestors 'none'; object-src 'none'; base-uri 'none'");
    next();
  });
  // The raw body is kept so the inbound mail signature can be checked against exactly what was posted.
  const keepRaw = (req: unknown, _res: unknown, buf: Buffer) => { (req as { rawBody: Buffer }).rawBody = buf; };
  // Mail with attachments and files uploaded by staff may be large. Everything a stranger can post to is kept small.
  app.use("/api/inbound", express.json({ limit: "8mb", verify: keepRaw }));
  app.use("/api/desk", express.json({ limit: "8mb", verify: keepRaw }));
  app.use(express.json({ limit: "200kb", verify: keepRaw }));
  app.use(express.urlencoded({ extended: false, limit: "100kb" }));
  registerInbound(app);
  registerApi(app);
  registerPublicApi(app);
  extra?.(app);
  app.use(express.static(PUBLIC_DIR, { extensions: ["html"] }));
  app.use("/api", (_req, res) => res.status(404).json({ error: "No such address." }));
  // A body that is too large or is not valid JSON: a plain answer, never the framework's page with file paths in it.
  app.use((err: { status?: number; type?: string }, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    const status = err?.status && err.status >= 400 && err.status < 500 ? err.status : 500;
    if (status === 500) console.error("[server]", (err as Error)?.message);
    res.status(status).json({ error: status === 413 ? "That is too large." : status === 400 ? "That could not be read." : "Something went wrong." });
  });
  return app;
}
