/** Starts Inbox. `npm run demo` loads made-up data and needs no keys. `npm start` runs it with your own settings. */
import { ENV } from "./env";

const demo = process.argv.includes("--demo");
if (demo) {
  // Fixed made-up values so the demo and `scripts/simulate.mjs` agree. Never use these outside the demo.
  process.env.INBOX_SECRET ||= "demo-only-secret-not-for-real-use";
  process.env.TWILIO_AUTH_TOKEN ||= "demo-only-text-token";
  process.env.INBOX_DATA_DIR ??= "";
}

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
// Once a minute: reply-time warnings, missed targets and escalation. It alerts staff; it never sends to a customer.
const { runAllTimers } = await import("./targets");
const ticker = setInterval(() => { runAllTimers().catch((e) => console.error("[timers]", (e as Error)?.message)); }, 60_000);
ticker.unref();
// Every five seconds: replies whose undo window or "send later" time has passed. Every two minutes: connected mailboxes.
const { sendDueAll, pollAllAccounts, retentionAll } = await import("./background");
setInterval(() => { retentionAll().catch((e) => console.error("[retention]", (e as Error)?.message)); }, 24 * 3600_000).unref();
setInterval(() => { sendDueAll().catch((e) => console.error("[send-due]", (e as Error)?.message)); }, 5_000).unref();
setInterval(() => { pollAllAccounts().catch((e) => console.error("[mailbox]", (e as Error)?.message)); }, 120_000).unref();
for (const sig of ["SIGINT", "SIGTERM"] as const) process.on(sig, () => server.close(() => process.exit(0)));
