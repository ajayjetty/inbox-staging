/** Custom fields: facts an account keeps about its customers beyond name, email and phone (a plan, an order number). */
import { withAccount, type Q } from "./db";
import { auditIn } from "./audit";
import type { Staff } from "./auth";

export type FieldDef = { key: string; label: string; kind: "text" | "number" | "date" | "choice"; choices: string[] | null };
/** Names a field may not take, because the desk uses them itself. */
const RESERVED = new Set(["name", "email", "phone", "address", "id"]);

export async function fieldDefs(q: Q): Promise<FieldDef[]> {
  return (await q.query<FieldDef>(`SELECT key, label, kind, choices FROM custom_fields ORDER BY id`)).rows;
}
export const listFields = (staff: Staff): Promise<FieldDef[]> => withAccount(staff.accountId, fieldDefs);

export async function saveField(staff: Staff, input: Record<string, unknown>): Promise<{ ok: boolean; why?: string }> {
  const key = String(input.key ?? "").trim().toLowerCase();
  if (!/^[a-z][a-z0-9_]{1,29}$/.test(key)) return { ok: false, why: "A field key is 2 to 30 lower-case letters, digits and underscores, starting with a letter." };
  if (RESERVED.has(key)) return { ok: false, why: "That name is used by the desk itself." };
  const label = String(input.label ?? key).trim().slice(0, 60) || key;
  const kind = ["text", "number", "date", "choice"].includes(String(input.kind)) ? String(input.kind) : "text";
  const choices = kind === "choice" ? (Array.isArray(input.choices) ? input.choices : []).map((c) => String(c).trim().slice(0, 60)).filter(Boolean).slice(0, 50) : null;
  if (kind === "choice" && !choices!.length) return { ok: false, why: "A choice field needs its choices." };
  await withAccount(staff.accountId, async (q) => {
    await q.query(`INSERT INTO custom_fields (account_id, key, label, kind, choices) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (account_id, key) DO UPDATE SET label = excluded.label, kind = excluded.kind, choices = excluded.choices`, [staff.accountId, key, label, kind, choices]);
    await auditIn(q, staff.accountId, { kind: "person", userId: staff.userId }, "field_saved", null, { key, kind });
  });
  return { ok: true };
}

/** A real calendar day. JavaScript reads 2027-02-31 as 3 March, so it is written back and compared. */
const isDay = (text: string): boolean => { const d = new Date(`${text}T00:00:00Z`); return /^\d{4}-\d{2}-\d{2}$/.test(text) && !Number.isNaN(d.getTime()) && d.toISOString().startsWith(text); };

/** Check one value against its field. Returns the tidy value, null to clear it, or a reason it is not acceptable. */
function checkValue(def: FieldDef, raw: unknown): { value: string | number | null } | { why: string } {
  const text = String(raw ?? "").trim();
  if (!text) return { value: null };
  if (def.kind === "number") { const n = Number(text); return Number.isFinite(n) ? { value: n } : { why: `${def.label} must be a number.` }; }
  if (def.kind === "date") return isDay(text) ? { value: text } : { why: `${def.label} must be a date like 2027-03-31.` };
  if (def.kind === "choice") return (def.choices ?? []).includes(text) ? { value: text } : { why: `${def.label} must be one of: ${(def.choices ?? []).join(", ")}.` };
  return { value: text.slice(0, 500) };
}

export async function setCustomerFields(staff: Staff, customerId: number, values: Record<string, unknown>): Promise<{ ok: boolean; why?: string; fields?: Record<string, unknown> }> {
  return withAccount(staff.accountId, async (q) => {
    const c = (await q.query<{ fields: Record<string, unknown> }>(`SELECT fields FROM customers WHERE id = $1`, [customerId])).rows[0];
    if (!c) return { ok: false, why: "There is no such customer." };
    const defs = await fieldDefs(q), next: Record<string, unknown> = { ...c.fields };
    for (const [key, raw] of Object.entries(values ?? {})) {
      const def = defs.find((d) => d.key === key);
      if (!def) return { ok: false, why: `There is no field called ${key}.` };
      const checked = checkValue(def, raw);
      if ("why" in checked) return { ok: false, why: checked.why };
      if (checked.value == null) delete next[key]; else next[key] = checked.value;
    }
    await q.query(`UPDATE customers SET fields = $2 WHERE id = $1`, [customerId, JSON.stringify(next)]);
    await auditIn(q, staff.accountId, { kind: "person", userId: staff.userId }, "customer_field_set", null, { customerId, keys: Object.keys(values ?? {}) });
    return { ok: true, fields: next };
  });
}
