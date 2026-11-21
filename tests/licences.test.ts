import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
// @ts-expect-error a plain JavaScript script
import { judge, readLock } from "../scripts/check-licences.mjs";

describe("licences, secrets and names before a release (task 192)", () => {
  it("judges a licence expression: permissive is fine, copyleft is not, a choice needs one permissive side, 'and' needs both", () => {
    for (const ok of ["MIT", "ISC", "BSD-2-Clause", "BSD-3-Clause", "Apache-2.0", "0BSD", "MIT-0", "(MIT OR EUPL-1.1+)", "(MIT AND Zlib)", "MIT OR GPL-3.0", "(Apache-2.0 OR MPL-2.0)", "PSF-2.0"]) expect(judge(ok), ok).toBe("ok");
    for (const bad of ["GPL-3.0", "GPL-2.0-only", "AGPL-3.0-or-later", "LGPL-2.1", "MPL-2.0", "EPL-2.0", "EUPL-1.2", "SSPL-1.0", "CC-BY-SA-4.0", "CC-BY-NC-4.0", "(MIT AND GPL-2.0)", "(GPL-2.0 OR LGPL-3.0)"]) expect(judge(bad), bad).toBe("copyleft");
    for (const unknown of ["", undefined, "SEE LICENSE IN LICENSE.txt", "UNLICENSED", "Custom"]) expect(judge(unknown), String(unknown)).toBe("unknown");
  });

  it("no installed package has a copyleft licence or none stated, for the server or for development", () => {
    const all = readLock() as Array<{ name: string; version: string; licence: string; dev: boolean; verdict: string }>;
    expect(all.length).toBeGreaterThan(200);
    expect(all.filter((p) => p.verdict !== "ok").map((p) => `${p.name}@${p.version}: ${p.licence}`)).toEqual([]);
    const doc = readFileSync("docs/licences.md", "utf8");
    // The written list is the one this lock file gives. If it fails, run `npm run licences`.
    expect(doc).toContain(`## What the server runs (${all.filter((p) => !p.dev).length} packages)`);
    expect(doc).toContain(`## Development and tests only (${all.filter((p) => p.dev).length} packages)`);
    expect(doc).toContain("no copyleft package, and none without a stated licence");
  });

  it("the project's own licence is MIT and is in the repository, the container and the package file", () => {
    expect(readFileSync("LICENSE", "utf8")).toMatch(/^MIT License/);
    expect(JSON.parse(readFileSync("package.json", "utf8")).license).toBe("MIT");
    expect(readFileSync("Dockerfile", "utf8")).toMatch(/COPY tsconfig\.json LICENSE \.\//);
  });

  it("the secret and name scan covers every kind of file the release holds, and is clean", async () => {
    const { execFileSync } = await import("node:child_process");
    const out = execFileSync(process.execPath, ["scripts/scan-names.mjs"], { encoding: "utf8" });
    expect(out).toMatch(/Scan clean: no secrets, no real-looking contact details, no banned words\./);
    // It walks every folder except these: installed packages, version history, a local data folder, and Python's own folders.
    expect(/const SKIP_DIRS = new Set\(\[([^\]]*)\]\)/.exec(readFileSync("scripts/scan-names.mjs", "utf8"))![1]).toBe('"node_modules", ".git", "data", ".venv", "__pycache__"');
    expect(readdirSync(".").filter((d) => ["src", "public", "docs", "examples", "tests", "scripts", "clients", "tools", "analytics"].includes(d)).length).toBe(9);
  });
});
