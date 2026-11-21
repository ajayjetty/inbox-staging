/** Puts the server together: body reading, the public and inbound addresses, the staff API, and the screens. */
import express, { type Express } from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { registerApi } from "./api";
import { registerInbound } from "./inbound";

const here = path.dirname(fileURLToPath(import.meta.url));
export const PUBLIC_DIR = path.resolve(here, "../../public");

export function buildApp(extra?: (app: Express) => void): Express {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", false);
  app.use((_req, res, next) => {
    res.set("X-Content-Type-Options", "nosniff");
    res.set("Referrer-Policy", "same-origin");
    next();
  });
  // The raw body is kept so the inbound mail signature can be checked against exactly what was posted.
  app.use(express.json({ limit: "1mb", verify: (req, _res, buf) => { (req as unknown as { rawBody: Buffer }).rawBody = buf; } }));
  app.use(express.urlencoded({ extended: false, limit: "100kb" }));
  registerInbound(app);
  registerApi(app);
  extra?.(app);
  app.use(express.static(PUBLIC_DIR, { extensions: ["html"] }));
  app.use("/api", (_req, res) => res.status(404).json({ error: "No such address." }));
  return app;
}
