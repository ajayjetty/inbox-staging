import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";

describe("the scored question set (task 50)", () => {
  it("runs with no key, prints a score, and gives no wrong answer to a visitor", () => {
    const out = execFileSync("npx", ["tsx", "scripts/eval.mts", "--strict"], { encoding: "utf8", env: { ...process.env, INBOX_EVAL_NO_WRITE: "1", ANTHROPIC_API_KEY: "", MODEL_BASE_URL: "", EMBEDDINGS_BASE_URL: "" } });
    const m = /Score: (\d+) of (\d+) right\. Wrong answers given: (\d+)\. Missed \(handed to a person\): (\d+) of (\d+) answerable\./.exec(out);
    expect(m, out).not.toBeNull();
    expect(Number(m![2])).toBe(40);
    expect(Number(m![3])).toBe(0);
    // A floor, so a change that makes search worse is noticed. Raise it when search gets better.
    expect(Number(m![1])).toBeGreaterThanOrEqual(31);
  });
});
