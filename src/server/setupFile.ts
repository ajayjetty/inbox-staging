/** Apply a setup file (hours, targets, AI rules, teams, routing rules) to one account. Used by the examples. */
import type { Staff } from "./auth";
import { listArticles, saveArticle } from "./knowledge";
import { saveRules } from "./rules";
import { listTeams, saveRule, saveTeam } from "./routing";
import { saveSettings, settingsOf } from "./settings";
import { teamOf } from "./tickets";

export type SetupFile = { settings?: Record<string, unknown>; aiRules?: Record<string, unknown>; teams?: Array<{ name: string; assignMethod?: string; members?: "all" | number[] }>; rules?: Array<{ name: string; conditions?: Record<string, unknown>; actions?: Record<string, unknown> }>; articles?: Array<{ title: string; body: string }> };

export async function applySetup(staff: Staff, file: SetupFile): Promise<{ teams: number; rules: number; problems: string[] }> {
  // Settings in a file replace the ones it names and keep the rest.
  if (file.settings) file = { ...file, settings: { ...(await settingsOf(staff.accountId)), ...file.settings } };
  const problems: string[] = [];
  if (file.settings) await saveSettings(staff.accountId, file.settings);
  if (file.aiRules) await saveRules(staff.accountId, file.aiRules);
  // Articles are added live (a setup file is written by the builder). One with the same title is replaced, not doubled.
  if (file.articles?.length) {
    const have = new Map((await listArticles(staff.accountId)).map((a) => [a.title as string, a.id as number]));
    for (const a of file.articles) await saveArticle(staff.accountId, { id: have.get(a.title), title: a.title, body: a.body, state: "live" }, staff.name);
  }
  const people = (await teamOf(staff.accountId)).map((u) => u.id);
  let teams = 0, rules = 0;
  for (const t of file.teams ?? []) {
    const had = (await listTeams(staff)).find((x) => x.name === t.name);
    const out = await saveTeam(staff, { id: had?.id, name: t.name, assignMethod: t.assignMethod, members: t.members === "all" || !t.members ? people : t.members });
    if (out.ok) teams++; else problems.push(`Team ${t.name}: ${out.why}`);
  }
  const byName = new Map((await listTeams(staff)).map((t) => [t.name as string, t.id as number]));
  let ord = 1;
  for (const r of file.rules ?? []) {
    const actions: Record<string, unknown> = { ...(r.actions ?? {}) };
    if (typeof actions.team === "string") { const id = byName.get(actions.team); if (!id) { problems.push(`Rule ${r.name}: there is no team called ${actions.team}`); continue; } actions.teamId = id; delete actions.team; }
    const out = await saveRule(staff, { name: r.name, ord: ord++, conditions: r.conditions ?? {}, actions });
    if (out.ok) rules++; else problems.push(`Rule ${r.name}: ${out.why}`);
  }
  return { teams, rules, problems };
}
