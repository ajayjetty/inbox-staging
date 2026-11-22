/** Starts Inbox. `npm run demo` loads made-up data and needs no keys. `npm start` runs it with your own settings. */
import { ENV } from "./env";

const demo = process.argv.includes("--demo");
if (demo) {
  // Fixed made-up values so the demo and `scripts/simulate.mjs` agree. Never use these outside the demo.
  process.env.INBOX_SECRET ||= "demo-only-secret-not-for-real-use";
  process.env.TWILIO_AUTH_TOKEN ||= "demo-only-text-token";
  process.env.INBOX_DATA_DIR ??= "";
  // With no model key, the demo reads messages with the stand-in word lists. A real install never does by default.
  if (!process.env.ANTHROPIC_API_KEY && !process.env.MODEL_BASE_URL) process.env.INBOX_READER ||= "stand-in";
}

// A server that keeps data does not start with a missing or placeholder secret: it would lock itself out of its own
// stored keys at the next restart.
const problems = ENV.startProblems(demo);
if (problems.length) { for (const p of problems) console.error(`Not starting: ${p}`); process.exit(1); }

// From here on, nothing the server prints can carry an email address, a phone number or a card number.
const { installLogScrubber, printPlain } = await import("./log");
installLogScrubber(ENV.logFormat);
const { openDb } = await import("./db");
const { buildApp } = await import("./app");
const { DEMO, seedDemo } = await import("./seed");
const { inboxAddressFor } = await import("./emailAddress");
const { modelName } = await import("./model");

await openDb();
let lines: string[] = [];
if (demo) {
  const { accountA } = await seedDemo();
  lines = [
    "",
    "  Inbox demo is running with made-up data.",
    `  Open            http://localhost:${ENV.port}`,
    `  Sign in as      ${DEMO.a.user.email}   password: ${DEMO.a.user.password}`,
    `  Second account  ${DEMO.b.user.email}   password: ${DEMO.b.user.password}`,
    `  Demo website    http://localhost:${ENV.port}/demo-site.html  (the chat a visitor sees)`,
    `  Forwarding      ${inboxAddressFor({ id: accountA, name: DEMO.a.name })}`,
    `  Model           ${modelName()}`,
    `  Sending         ${ENV.liveSend ? "LIVE" : "local catcher: nothing leaves this machine"}`,
    "  Pretend to be a customer:  node scripts/simulate.mjs email   |   node scripts/simulate.mjs text",
    "",
  ];
}
// A builder's own channels, named in INBOX_PLUGINS. A plug-in that cannot be loaded stops the start: better than running without it.
const plugged = await (await import("./plugins")).loadPlugins();
if (plugged.length) lines.push(`  Plug-ins        ${plugged.join(", ")}`, "");
const server = buildApp().listen(ENV.port, ENV.host, () => {
  // The start-up lines hold nothing personal except the demo's made-up sign-ins, so they are printed as they are.
  printPlain(lines.length ? lines.join("\n") : `Inbox is listening on http://${ENV.host === "0.0.0.0" ? "localhost" : ENV.host}:${ENV.port}`);
  printPlain(`  Process id ${process.pid} (stop with: kill ${process.pid})`);
});
// Background work (reply-time timers, replies set for later, mailbox checks, retention, large imports) is a queue of
// jobs in the database. Every server process works the same queue, and each job is done by one of them.
const { registerJobs } = await import("./background");
await registerJobs();
const worker = await (await import("./jobs")).startWorker();
for (const sig of ["SIGINT", "SIGTERM"] as const) process.on(sig, () => server.close(() => process.exit(0)));
