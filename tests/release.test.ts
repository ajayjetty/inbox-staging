import { describe, expect, it } from "vitest";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
// @ts-expect-error a plain JavaScript script
import { checkTasks } from "../scripts/check-tasks.mjs";

describe("the 200 tasks (task 190)", () => {
  it("every task is ticked, or named in KNOWN_ISSUES.md with the reason it is not done", () => {
    const out = checkTasks();
    expect(out.problems).toEqual([]);
    expect(out.total).toBe(200);
    expect(out.done + out.early + out.open.length).toBe(200);
    // Only V1 (tasks 1 to 24) may be counted as done until its gate has passed: see VERSIONS.md.
    expect(out.done).toBeLessThanOrEqual(24);
    // The ones not done are the ones that need the owner, a second machine, or Docker. Nothing else is left open.
    expect(out.open.every((n: number) => [173, 191, 196, 200].includes(n))).toBe(true);
    for (const e of out.explained) expect(e.why.length, `task ${e.number}`).toBeGreaterThan(60);
  });

  it("the check notices a task that is neither ticked nor explained, one explained but ticked, and a list that is not 200 long", () => {
    const tasks = Array.from({ length: 200 }, (_, i) => `- [${i === 49 ? " " : "x"}] ${i + 1}. [code] Something. Proof: test.`).join("\n");
    expect(checkTasks(tasks, "").problems).toEqual(['task 50 is not ticked and KNOWN_ISSUES.md does not say why ("Task 50 (not done): ...")']);
    expect(checkTasks(tasks, "12. Task 50 (not done): it needs a carrier account that the build session did not have.").problems).toEqual([]);
    expect(checkTasks(tasks, "Task 50 (not done): too short").problems.length).toBe(1);
    expect(checkTasks(tasks.replace("- [ ] 50.", "- [x] 50."), "Task 50 (not done): it needs a carrier account that the build session did not have.").problems).toEqual(["task 50 is ticked in TASKS.md but KNOWN_ISSUES.md says it is not done"]);
    expect(checkTasks(tasks.split("\n").slice(0, 199).join("\n"), "").problems[0]).toBe("TASKS.md has 199 tasks, not 200");
  });
});

describe("the documentation site (task 187)", () => {
  it("builds locally from the repository's own files: every page listed exists, and every link between pages leads to a page", async () => {
    const { buildDocs } = await import("../scripts/build-docs.mts" as string);
    const out = mkdtempSync(path.join(tmpdir(), "inbox-site-"));
    try {
      const built = buildDocs(out);
      expect(built.missing).toEqual([]);
      expect(built.pages).toBeGreaterThan(55);
      const pages = built.files.filter((f: string) => f.endsWith(".html"));
      expect(pages).toContain("index.html");
      const broken: string[] = [];
      for (const rel of pages) {
        const html = readFileSync(path.join(out, rel), "utf8");
        expect(html, rel).toMatch(/^<!doctype html><html lang="en">/);
        expect(html, rel).toContain('<a class="skip" href="#content">');
        expect(html, rel).toMatch(/<title>[^<]+ · Inbox<\/title>/);
        expect(html, rel).toContain('<nav aria-label="Pages">');
        expect(html, rel).not.toContain(String.fromCharCode(0x2014));
        for (const m of html.matchAll(/(?:href|src)="([^"#]+)(?:#[^"]*)?"/g)) {
          if (/^(https?:|mailto:)/.test(m[1])) continue;
          if (!existsSync(path.join(out, path.dirname(rel), m[1]))) broken.push(`${rel} -> ${m[1]}`);
        }
      }
      expect(broken).toEqual([]);
      // A draft says it is a draft on the page itself.
      for (const rel of pages.filter((p: string) => p.startsWith("blog/"))) expect(readFileSync(path.join(out, rel), "utf8"), rel).toContain("A draft. It has not been published anywhere.");
      expect(pages.filter((p: string) => p.startsWith("blog/")).length).toBe(12);
      expect(pages.filter((p: string) => p.startsWith("use-cases/")).length).toBe(11);
      // The home page reaches every page.
      const home = readFileSync(path.join(out, "index.html"), "utf8");
      for (const rel of pages.filter((p: string) => p !== "index.html")) expect(home, rel).toContain(`href="${rel}"`);
      expect(readFileSync(path.join(out, "style.css"), "utf8")).toContain("prefers-color-scheme: dark");
    } finally { rmSync(out, { recursive: true, force: true }); }
  });

  it("the release files exist and say plainly that nothing is published and who has not been named", () => {
    expect(readFileSync("CHANGELOG.md", "utf8")).toMatch(/Inbox has not been published/);
    expect(readFileSync("docs/release/1.0-rc.md", "utf8")).toMatch(/\*\*Nothing has been published\.\*\*/);
    expect(readFileSync("docs/release/1.0-release-note.md", "utf8")).toMatch(/It has not been\. This is release candidate 1/);
    expect(readFileSync("SUPPORT.md", "utf8")).toMatch(/\*\*Not yet named\.\*\*/);
    for (const draft of ["inbox-1-0", "a-year-of-building", "what-we-measured", "moving-off-a-paid-desk", "the-wall-between-accounts"]) expect(readFileSync(`docs/blog/${draft}.md`, "utf8"), draft).toMatch(/\*Draft\. Not published\./);
    // The comparison page says "unknown" where the research did, and names no figure of its own for another product.
    const cmp = readFileSync("docs/comparison.md", "utf8");
    expect((cmp.match(/\*\*[Uu]nknown\*\*/g) ?? []).length).toBeGreaterThanOrEqual(8);
    expect(cmp).toMatch(/Nothing here was measured by running the other products/);
  });
});
