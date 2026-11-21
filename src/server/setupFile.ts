/** Apply a setup file (hours, targets, AI rules, teams, routing rules) to one account. Used by the examples. */
import { readFileSync } from "node:fs";
import path from "node:path";
import type { Staff } from "./auth";
import { saveLimit } from "./actions";
import { saveField } from "./fields";
import { linkForm, saveForm } from "./forms";
import { listArticles, saveArticle } from "./knowledge";
import { saveRules } from "./rules";
import { listTeams, saveRule, saveTeam } from "./routing";
import { saveSettings, settingsOf } from "./settings";
import { teamOf } from "./tickets";

export type SetupFile = { settings?: Record<string, unknown>; aiRules?: Record<string, unknown>; teams?: Array<{ name: string; assignMethod?: string; members?: "all" | number[] }>; rules?: Array<{ name: string; conditions?: Record<string, unknown>; actions?: Record<string, unknown> }>; articles?: Array<{ title: string; body: string }>;
  fields?: Array<Record<string, unknown>>; limits?: Array<{ action: string; maxAmount?: number | null; maxPerDay?: number | null }>;
  /** Forms to upload: `file` is a path beside the setup file. `links` says which fact goes in which blank. */
  forms?: Array<{ name: string; file: string; links?: Record<string, string> }> };

export async function applySetup(staff: Staff, file: SetupFile, baseDir = "."): Promise<{ teams: number; rules: number; problems: string[] }> {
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
  for (const f of file.fields ?? []) { const out = await saveField(staff, f); if (!out.ok) problems.push(`Field ${String(f.key)}: ${out.why}`); }
  for (const l of file.limits ?? []) { const out = await saveLimit(staff, l.action, l.maxAmount ?? null, l.maxPerDay ?? null); if (!out.ok) problems.push(`Limit for ${l.action}: ${out.why}`); }
  for (const f of file.forms ?? []) {
    try {
      const made = await saveForm(staff, f.name, path.basename(f.file), new Uint8Array(readFileSync(path.resolve(baseDir, f.file))));
      if (!made.ok) { problems.push(`Form ${f.name}: ${made.why}`); continue; }
      if (f.links) { const linked = await linkForm(staff, made.id!, f.links); if (!linked.ok) problems.push(`Form ${f.name}: ${linked.why}`); }
    } catch (e) { problems.push(`Form ${f.name}: ${(e as Error).message}`); }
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
