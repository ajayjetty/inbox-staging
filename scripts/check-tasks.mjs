// Is every one of the 200 tasks either ticked, or named in KNOWN_ISSUES.md with the reason it is not done?
//   node scripts/check-tasks.mjs
import { readFileSync } from "node:fs";

export function checkTasks(tasksText = readFileSync("TASKS.md", "utf8"), issuesText = readFileSync("KNOWN_ISSUES.md", "utf8")) {
  // [x] done and counted. [~] built early: the code exists, the tick does not count until its version is verified. [ ] not done.
  const tasks = [...tasksText.matchAll(/^- \[( |x|~)\] (\d+)\. (.*)$/gm)].map((m) => ({ done: m[1] === "x", early: m[1] === "~", number: Number(m[2]), text: m[3] }));
  const numbers = tasks.map((t) => t.number);
  const problems = [];
  if (tasks.length !== 200) problems.push(`TASKS.md has ${tasks.length} tasks, not 200`);
  for (let n = 1; n <= 200; n++) if (numbers.filter((x) => x === n).length !== 1) problems.push(`task ${n} appears ${numbers.filter((x) => x === n).length} times`);
  const open = tasks.filter((t) => !t.done && !t.early), explained = [];
  for (const t of open) {
    // A line in KNOWN_ISSUES.md of the form "Task 173 (not done): ... because ...".
    const line = new RegExp(`^.*\\bTask ${t.number} \\(not done\\): (.{30,})$`, "m").exec(issuesText);
    if (!line) problems.push(`task ${t.number} is not ticked and KNOWN_ISSUES.md does not say why ("Task ${t.number} (not done): ...")`);
    else explained.push({ number: t.number, why: line[1] });
  }
  // The other way round: a task said to be not done must not also be ticked.
  for (const m of issuesText.matchAll(/\bTask (\d+) \(not done\)/g)) if (tasks.find((t) => t.number === Number(m[1]))?.done) problems.push(`task ${m[1]} is ticked in TASKS.md but KNOWN_ISSUES.md says it is not done`);
  return { total: tasks.length, done: tasks.filter((t) => t.done).length, early: tasks.filter((t) => t.early).length, open: open.map((t) => t.number), explained, problems };
}

if (process.argv[1] && process.argv[1].endsWith("check-tasks.mjs")) {
  const out = checkTasks();
  console.log(`${out.done} of ${out.total} tasks are done and counted. ${out.early} more are built early and do not count until their version is verified.`);
  for (const e of out.explained) console.log(`Task ${e.number} is not done: ${e.why}`);
  for (const p of out.problems) console.log(`PROBLEM: ${p}`);
  process.exit(out.problems.length ? 1 : 0);
}
