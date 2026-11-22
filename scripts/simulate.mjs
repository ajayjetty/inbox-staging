// Pretend to be a customer writing to the demo, over the real signed addresses.
//   node scripts/simulate.mjs email ["message"] [from]
//   node scripts/simulate.mjs text  ["message"] [from]
// It uses the demo's fixed made-up secrets, so it only works against `npm run demo`. Nothing leaves this machine.
import crypto from "node:crypto";
const [kind = "email", message, from] = process.argv.slice(2);
const base = process.env.INBOX_PUBLIC_URL || `http://localhost:${process.env.PORT || 4100}`;
const SECRET = process.env.INBOX_SECRET || "demo-only-secret-not-for-real-use";
const TOKEN = process.env.TWILIO_AUTH_TOKEN || "demo-only-text-token";
const id = crypto.randomBytes(6).toString("hex");

if (kind === "email") {
  const sig = crypto.createHmac("sha256", SECRET).update("inbox:1").digest("hex").slice(0, 10);
  const body = JSON.stringify({ to: `harbor-bikes.1.${sig}@in.example.com`, from: from || "Ines Duarte <ines.duarte@example.com>", subject: "A question", text: message || "Hello, what is covered by the warranty on a frame?", messageId: `sim-${id}` });
  const at = String(Date.now()); // the time is signed with the body, so an old post cannot be replayed
  const res = await fetch(`${base}/api/inbound/email`, { method: "POST", headers: { "content-type": "application/json", "x-inbox-time": at, "x-inbox-signature": crypto.createHmac("sha256", SECRET).update(`${at}.${body}`).digest("hex") }, body });
  console.log(res.status, await res.text());
} else if (kind === "text") {
  const params = { From: from || "+12025550155", To: "+12025550100", Body: message || "Hi, are you open on Sunday?", MessageSid: `SM${id}` };
  const url = `${base}/api/inbound/channel/text`;
  const data = Object.keys(params).sort().reduce((acc, k) => acc + k + params[k], url);
  const res = await fetch(url, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", "x-twilio-signature": crypto.createHmac("sha1", TOKEN).update(data).digest("base64") }, body: new URLSearchParams(params).toString() });
  console.log(res.status, await res.text());
} else {
  console.log("Usage: node scripts/simulate.mjs email|text [\"message\"] [from]");
}
