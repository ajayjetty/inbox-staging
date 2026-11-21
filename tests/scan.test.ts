import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, cpSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

describe("the repo scan", () => {
  it("finds no secrets, real-looking contact details or banned words in the repo", () => {
    expect(execFileSync("node", ["scripts/scan-names.mjs"], { encoding: "utf8" })).toMatch(/Scan clean/);
  });

  it("does fail when one is planted", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "inbox-scan-"));
    cpSync("scripts/scan-names.mjs", path.join(dir, "scan.mjs"));
    writeFileSync(path.join(dir, "notes.md"), ["Call 415-867-" + "5309 today", "write to jane@g" + "mail.com", `a dash ${String.fromCharCode(0x2014)} here`, "key sk-ant-" + "a".repeat(30)].join("\n"));
    let out = "";
    try { execFileSync("node", ["scan.mjs"], { cwd: dir, encoding: "utf8", stdio: "pipe" }); } catch (e) { out = String((e as { stderr?: string }).stderr); }
    expect(out).toMatch(/4 problem/);
  });
});
