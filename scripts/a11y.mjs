// QUALITY.md M1: run axe on each main screen of a running demo, at desktop and phone width. Serious or critical fails.
//   BASE=http://localhost:4100 node scripts/a11y.mjs       (needs: npx playwright install chromium)
import { readFileSync } from "node:fs";
import { chromium } from "playwright";
const base = process.env.BASE ?? "http://localhost:4100", axe = readFileSync("node_modules/axe-core/axe.min.js", "utf8");
const browser = await chromium.launch(); let failed = 0;
for (const [label, viewport] of [["desktop", { width: 1280, height: 800 }], ["phone", { width: 375, height: 812 }]]) {
  // The page's own script rules would block the injected checker, so they are bypassed for this test browser only.
  const page = await (await browser.newContext({ viewport, bypassCSP: true })).newPage();
  page.on("pageerror", (e) => { failed++; console.log(`${label}: the page threw: ${e.message}`); });
  const check = async (name) => {
    await page.evaluate(axe);
    const r = await page.evaluate(() => globalThis.axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag22aa"] }));
    const bad = r.violations.filter((v) => ["serious", "critical"].includes(v.impact));
    failed += bad.length;
    console.log(`${label} ${name}: ${bad.length} serious or critical${bad.length ? ": " + bad.map((v) => `${v.id} (${v.nodes.length}) ${v.nodes[0].target}`).join("; ") : ""}`);
  };
  await page.goto(base); await page.waitForSelector("#email", { state: "visible" }); await check("sign-in");
  await page.fill("#email", "maya@harborbikes.example"); await page.fill("#password", "demo-harbor-bikes"); await page.click("#signin-form button[type=submit]");
  await page.waitForSelector("#list li");
  for (const tab of ["conversations", "customers", "knowledge", "reports", "sent", "audit", "security", "setup"]) { await page.click(`.tab[data-tab="${tab}"]`); await page.waitForTimeout(700); await check(tab); }
  await page.goto(`${base}/demo-site.html`); await check("demo site with chat");
  await page.goto(`${base}/c/demo-harbor-bikes`); await check("plain chat page");
  await page.goto(`${base}/help.html?key=demo-harbor-bikes`); await check("help page");
}
await browser.close();
process.exit(failed ? 1 : 0);
