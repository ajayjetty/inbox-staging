import { describe, expect, it } from "vitest";
import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { boot } from "./helper";

const PY = "analytics/.venv/bin/python";
const run = (args: string[]) => new Promise<{ code: number; out: string }>((resolve) => execFile(PY, args, { encoding: "utf8", timeout: 240_000 }, (err, stdout, stderr) => resolve({ code: err ? Number((err as { code?: number }).code ?? 1) : 0, out: `${stdout}${stderr}` })));

// These need the Python libraries (see analytics/README.md). Where they are not installed, the tests are skipped
// and say so, so a clean clone still passes with Node alone.
describe.skipIf(!existsSync(PY))("the analysis notebooks (tasks 129 to 132)", () => {
  it("each planted effect is recovered, and the placebo that does nothing is not reported as an effect", async () => {
    expect((await run(["analytics/make_data.py"])).code).toBe(0);
    const r = await run(["analytics/analyses.py"]);
    expect(r.out).toMatch(/10 of 10 planted effects recovered/);
    expect(r.code).toBe(0);
    for (const claim of ["Billing tickets resolve at about half the rate", "A slow reply goes with leaving sooner", "Legacy customers' contacts rise by about 0.15 a month", "Adjusting for usage recovers the planted effect of -0.8", "The naive comparison gets the article wrong", "The placebo, which does nothing, is NOT reported as an effect"]) expect(r.out, claim).toContain(`recovered     ${claim}`);
    expect(r.out).not.toMatch(/NOT RECOVERED/);
  }, 300_000);

  it("the desk's own event export loads into the first analysis", async () => {
    const t = await boot();
    try {
      for (let i = 0; i < 6; i++) { const id = (await t.mailIn({ from: `nb${i}@example.com`, text: "Can I return an unused item?" })).body.conversationId; if (i < 4) { await t.call(t.cookieA, `/api/desk/conversations/${id}/reply`, { body: "Yes, within 30 days." }); await t.call(t.cookieA, `/api/desk/conversations/${id}/status`, { status: "solved" }); } }
      const csv = await (await fetch(`${t.base}/api/desk/export/events.csv`, { headers: { cookie: t.cookieA } })).text();
      const file = path.join(mkdtempSync(path.join(tmpdir(), "inbox-export-")), "events.csv");
      writeFileSync(file, csv);
      const r = await run(["analytics/from_export.py", file]);
      expect(r.code, r.out).toBe(0);
      expect(r.out).toMatch(/Tickets: \d+\. Solved: 4\. Still open: \d+\./);
      expect(r.out).toMatch(/counting open tickets as not finished yet/);
      writeFileSync(file, "a,b\n1,2\n");
      expect((await run(["analytics/from_export.py", file])).out).toMatch(/does not have the export's columns/);
    } finally { await t.stop(); }
  }, 300_000);
});

describe("the analysis notebooks are honest about their labels", () => {
  it("only the analysis with refutation tests can be labelled as tested for cause", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("analytics/analyses.py", "utf8");
    expect(src.match(/"label": "association"/g)?.length).toBe(3);
    expect(src).toContain('"label": "causal_tested" if (real and passed) else "association"');
    expect(src).toContain("placebo_treatment_refuter"); expect(src).toContain("random_common_cause"); expect(src).toContain("data_subset_refuter");
  });
});
