// A made-up order system to try actions against, on your own machine. It keeps three orders in memory, checks
// that each request is signed by the desk, and gives a refund once per key however often it is asked.
//   ORDER_SYSTEM_SECRET=a-shared-secret-of-16-plus node examples/returns/order-system.mjs
// It listens on http://localhost:4200. This is an example to read and copy from, not a real order system.
import crypto from "node:crypto";
import http from "node:http";

const secret = process.env.ORDER_SYSTEM_SECRET || "a-shared-secret-of-16-plus";
const orders = new Map([
  ["5512", { number: "5512", status: "delivered", total: 89, currency: "USD", placedAt: "2027-01-04T10:00:00Z", items: [{ name: "Helmet", quantity: 1 }], email: "priya.raman@example.com" }],
  ["5513", { number: "5513", status: "shipped", total: 24.5, currency: "USD", placedAt: "2027-01-06T15:30:00Z", items: [{ name: "Inner tube", quantity: 2 }] }],
  ["5514", { number: "5514", status: "processing", total: 640, currency: "USD", placedAt: "2027-01-07T09:10:00Z", items: [{ name: "City bike", quantity: 1 }] }],
]);
const refunds = new Map();

http.createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => { raw += c; });
  req.on("end", () => {
    const send = (status, data) => { res.statusCode = status; res.setHeader("content-type", "application/json"); res.end(JSON.stringify(data)); };
    // The desk signs the time and the body together. An old or changed request is refused.
    const at = String(req.headers["x-inbox-time"] ?? "");
    const want = crypto.createHmac("sha256", secret).update(`${at}.${raw}`).digest("hex");
    if (req.headers["x-inbox-signature"] !== want || Math.abs(Date.now() - Number(at)) > 5 * 60_000) return send(401, { message: "this request was not signed by the desk" });
    const body = raw ? JSON.parse(raw) : {};
    const order = /^\/orders\/(.+)$/.exec(req.url ?? "");
    if (order && req.method === "GET") { const o = orders.get(decodeURIComponent(order[1])); return o ? send(200, o) : send(404, { message: "no such order" }); }
    if (req.url === "/refunds" && req.method === "POST") {
      const o = orders.get(String(body.order));
      if (!o) return send(404, { message: "no such order" });
      if (refunds.has(body.idempotencyKey)) return send(200, refunds.get(body.idempotencyKey));
      const already = [...refunds.values()].filter((r) => r.order === o.number).reduce((n, r) => n + r.amount, 0);
      if (already + Number(body.amount) > o.total) return send(422, { message: `that is more than is left to refund on order ${o.number}` });
      const made = { id: `R-${refunds.size + 1}`, status: "done", order: o.number, amount: Number(body.amount) };
      refunds.set(body.idempotencyKey, made);
      console.log(`Refunded ${made.amount} on order ${o.number} (${body.reason})`);
      return send(200, made);
    }
    if (req.url === "/contacts" && req.method === "POST") { console.log("Contact change:", JSON.stringify(body)); return send(200, { ok: true }); }
    send(404, { message: "no such address" });
  });
}).listen(4200, "127.0.0.1", () => console.log("The made-up order system is on http://localhost:4200"));
