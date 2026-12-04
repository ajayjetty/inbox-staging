/**
 * Actions: the things the desk may do in other systems. Each is a typed entry with named inputs. An action is first
 * PROPOSED, which writes down exactly what it would do in plain words. Nothing happens until a signed-in person says
 * yes to that proposal, and a proposal can be approved once: two clicks, or two people, run it one time.
 *
 * The same rule as for messages: nothing leaves without a yes. A model may propose an action. It can never run one.
 */
import { readJson } from "./readJson";
import crypto from "node:crypto";
import { withAccount, type Q, type Row } from "./db";
import { auditIn } from "./audit";
import { connectorFor, signedRequest, SystemRefused } from "./connector";
import { ENV } from "./env";
import { assertPublicUrl } from "./imports";
import { publicFetch } from "./publicFetch";
import { phoneKey } from "./phone";
import { suppress } from "./privacy";
import type { Staff } from "./auth";

type ActionInput = { key: string; label: string; kind: "text" | "number"; required?: boolean };
type ActionContext = { accountId: number; conversationId: number; customer: Row | null; runId: number; key: string };
type ActionResult = { said: string; data?: Record<string, unknown> };
export type ActionDef = {
  name: string;
  label: string;
  /** True when it changes something outside. A read-only action still needs a yes, because it sends customer details out. */
  changes: boolean;
  inputs: ActionInput[];
  /** The input that is a sum of money, if any. Limits apply to it. */
  amountKey?: string;
  /** Exactly what will happen, in words a person can check before saying yes. */
  preview(input: Record<string, string | number>, c: { customer: Row | null }): string;
  run(input: Record<string, string | number>, ctx: ActionContext): Promise<ActionResult>;
};

const money = (n: unknown): string => Number(n).toFixed(2);

const BUILT_IN: ActionDef[] = [
  {
    name: "lookup_order", label: "Look up an order", changes: false,
    inputs: [{ key: "order", label: "Order number", kind: "text", required: true }],
    preview: (i) => `Look up order ${i.order} in your order system. Nothing is changed there.`,
    async run(i, ctx) {
      const system = await connectorFor(ctx.accountId);
      if (!system) throw new SystemRefused("no order system is connected");
      const o = await system.lookupOrder(String(i.order));
      if (!o) return { said: `There is no order ${i.order} in your order system.`, data: { found: false } };
      const items = (o.items ?? []).map((x) => `${x.quantity ?? 1} x ${x.name}`).join(", ");
      return { said: `Order ${o.number}: ${o.status}${o.total != null ? `, total ${money(o.total)}${o.currency ? ` ${o.currency}` : ""}` : ""}${o.placedAt ? `, placed ${o.placedAt.slice(0, 10)}` : ""}${items ? `. Items: ${items}` : ""}.`, data: { found: true, order: o } };
    },
  },
  {
    name: "refund", label: "Refund an order", changes: true, amountKey: "amount",
    inputs: [{ key: "order", label: "Order number", kind: "text", required: true }, { key: "amount", label: "Amount", kind: "number", required: true }, { key: "reason", label: "Reason", kind: "text", required: true }],
    preview: (i) => `Refund ${money(i.amount)} on order ${i.order}. Reason: ${i.reason}. This is done in your order system and cannot be undone from here.`,
    async run(i, ctx) {
      const system = await connectorFor(ctx.accountId);
      if (!system) throw new SystemRefused("no order system is connected");
      // The key is the same for the same refund on the same ticket, so the other system can refuse a second copy.
      const out = await system.refund({ order: String(i.order), amount: Number(i.amount), reason: String(i.reason), idempotencyKey: ctx.key });
      return { said: `Refunded ${money(i.amount)} on order ${i.order}. Your order system's reference: ${out.id || "none given"}.`, data: { refund: out } };
    },
  },
  {
    name: "update_contact", label: "Change contact details", changes: true,
    inputs: [{ key: "email", label: "New email", kind: "text" }, { key: "phone", label: "New phone", kind: "text" }, { key: "address", label: "New address", kind: "text" }],
    preview(i, c) {
      const parts = [i.email && `email to ${i.email}`, i.phone && `phone to ${i.phone}`, i.address && `address to ${i.address}`].filter(Boolean);
      return `Change this customer's ${parts.join(", ")}${c.customer?.email ? ` (now ${c.customer.email})` : ""}, here and in your order system.`;
    },
    async run(i, ctx) {
      if (!ctx.customer) throw new SystemRefused("this ticket has no customer on file");
      const set: Record<string, string> = {};
      if (i.email) set.email = String(i.email).trim().toLowerCase();
      if (i.phone) set.phone = phoneKey(String(i.phone));
      if (i.address) set.address = String(i.address).trim();
      const system = await connectorFor(ctx.accountId);
      if (system) await system.updateContact({ match: { email: ctx.customer.email, phone: ctx.customer.phone }, set });
      await withAccount(ctx.accountId, async (q) => {
        // The record of agreement stays with the old address: a new address has agreed to nothing yet. Someone who asked
        // not to be contacted stays opted out at both: the row keeps its mark, and the old address gets one of its own.
        const was = (await q.query<{ email: string | null; phone: string | null; opt_out_email: boolean; opt_out_text: boolean }>(`SELECT email, phone, opt_out_email, opt_out_text FROM customers WHERE id = $1`, [ctx.customer!.id])).rows[0];
        if (set.email && was?.email && was.opt_out_email) await suppress(q, ctx.accountId, "email", was.email);
        if (set.phone && was?.phone && was.opt_out_text) await suppress(q, ctx.accountId, "text", was.phone);
        // A bounce was about the old address.
        if (set.email) await q.query(`UPDATE customers SET email = $2, email_bounced = email_bounced AND lower(email) = $2 WHERE id = $1`, [ctx.customer!.id, set.email]);
        if (set.phone) await q.query(`UPDATE customers SET phone = $2 WHERE id = $1`, [ctx.customer!.id, set.phone]);
        if (set.address) await q.query(`UPDATE customers SET fields = fields || $2::jsonb WHERE id = $1`, [ctx.customer!.id, JSON.stringify({ address: set.address })]);
      });
      return { said: `Changed ${Object.keys(set).join(", ")}${system ? " here and in your order system" : " here (no order system is connected)"}.`, data: { set } };
    },
  },
];

/** A builder's own action: Inbox posts a signed request to their address and shows what it answers. */
function customDef(row: Row): ActionDef {
  const inputs = (Array.isArray(row.inputs) ? row.inputs : []) as ActionInput[];
  return {
    name: row.name, label: row.label, changes: true, inputs,
    preview: (i) => `Run "${row.label}" at ${new URL(row.url).host} with: ${inputs.map((f) => `${f.label} = ${i[f.key] ?? ""}`).join(", ") || "no inputs"}. What it does there is up to that system.`,
    async run(i, ctx) {
      const url = await assertPublicUrl(row.url, { allowPrivateForTests: ENV.allowPrivateTargetsForTests });
      const secret = await hookSecret(ctx.accountId);
      const body = JSON.stringify({ action: row.name, input: i, ticket: ctx.conversationId, customer: ctx.customer ? { name: ctx.customer.name, email: ctx.customer.email, phone: ctx.customer.phone } : null, idempotencyKey: ctx.key });
      const resp = await publicFetch(url, { method: "POST", signal: AbortSignal.timeout(20_000), headers: signedRequest(secret, body), body });
      const data = await readJson<{ ok?: boolean }>(resp);
      if (resp.status >= 400 && resp.status < 500) throw new SystemRefused(String(data.message ?? `it answered ${resp.status}`));
      if (!resp.ok) throw new Error(`it answered ${resp.status}`);
      if (data.notJson) throw new Error(String(data.message));
      if (data.ok === false) throw new SystemRefused(String(data.message ?? "it said no"));
      return { said: String(data.message ?? "Done.").slice(0, 500), data: data as Record<string, unknown> };
    },
  };
}
/** The secret a builder's own actions are signed with: the connector's, so there is one secret to share. */
async function hookSecret(accountId: number): Promise<string> {
  const row = (await withAccount(accountId, (q) => q.query<{ secret_enc: string }>(`SELECT secret_enc FROM connectors LIMIT 1`))).rows[0];
  if (!row) throw new SystemRefused("set a shared secret under the order system first, so your action can check the request is from this desk");
  return (await import("./secrets")).decrypt(row.secret_enc);
}

export async function actionsFor(accountId: number): Promise<ActionDef[]> {
  const custom = (await withAccount(accountId, (q) => q.query(`SELECT name, label, inputs, url FROM custom_actions ORDER BY name`))).rows;
  return [...BUILT_IN, ...custom.map(customDef)];
}

export async function saveCustomAction(staff: Staff, input: Record<string, unknown>): Promise<{ ok: boolean; why?: string }> {
  const name = String(input.name ?? "").trim().toLowerCase();
  if (!/^[a-z][a-z0-9_]{2,39}$/.test(name)) return { ok: false, why: "An action name is 3 to 40 lower-case letters, digits and underscores." };
  if (BUILT_IN.some((a) => a.name === name)) return { ok: false, why: "That name belongs to a built-in action." };
  const label = String(input.label ?? "").trim().slice(0, 80);
  if (!label) return { ok: false, why: "Give the action a label people will see." };
  const inputs = (Array.isArray(input.inputs) ? input.inputs : []).slice(0, 12).map((f: any) => ({ key: String(f?.key ?? "").trim(), label: String(f?.label ?? f?.key ?? "").trim().slice(0, 60), kind: f?.kind === "number" ? "number" : "text", required: f?.required === true }));
  if (inputs.some((f) => !/^[a-z][a-z0-9_]{0,29}$/.test(f.key))) return { ok: false, why: "Each input needs a key of lower-case letters, digits and underscores." };
  try { await assertPublicUrl(String(input.url ?? ""), { allowPrivateForTests: ENV.allowPrivateTargetsForTests }); } catch (e) { return { ok: false, why: (e as Error).message }; }
  await withAccount(staff.accountId, (q) => q.query(`INSERT INTO custom_actions (account_id, name, label, inputs, url) VALUES ($1,$2,$3,$4,$5)
    ON CONFLICT (account_id, name) DO UPDATE SET label = excluded.label, inputs = excluded.inputs, url = excluded.url`, [staff.accountId, name, label, JSON.stringify(inputs), String(input.url).trim()]));
  return { ok: true };
}

/** Tidy and check the inputs a person or a model gave against the action's own list. Unknown keys are dropped. */
function checkInput(def: ActionDef, raw: unknown): { input?: Record<string, string | number>; why?: string } {
  const given = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>, input: Record<string, string | number> = {};
  for (const f of def.inputs) {
    const v = given[f.key];
    const empty = v == null || String(v).trim() === "";
    if (empty) { if (f.required) return { why: `${f.label} is needed.` }; continue; }
    if (f.kind === "number") {
      const n = Number(v);
      if (!Number.isFinite(n) || n <= 0) return { why: `${f.label} must be a number above zero.` };
      input[f.key] = Math.round(n * 100) / 100;
    } else input[f.key] = String(v).replace(/[\u0000-\u001f]+/g, " ").trim().slice(0, 500);
  }
  if (!Object.keys(input).length) return { why: "Give at least one thing to do." };
  return { input };
}

async function limitRefusal(q: Q, def: ActionDef, input: Record<string, string | number>): Promise<string | null> {
  const lim = (await q.query<{ max_amount: string | null; max_per_day: number | null }>(`SELECT max_amount, max_per_day FROM action_limits WHERE action = $1`, [def.name])).rows[0];
  if (!lim) return null;
  if (lim.max_amount != null && def.amountKey && Number(input[def.amountKey]) > Number(lim.max_amount)) return `${money(input[def.amountKey])} is over this account's limit of ${money(lim.max_amount)} for "${def.label}".`;
  if (lim.max_per_day != null) {
    const today = (await q.query<{ n: number }>(`SELECT count(*)::int AS n FROM action_runs WHERE action = $1 AND status IN ('running','done') AND approved_at >= date_trunc('day', now())`, [def.name])).rows[0].n;
    if (today >= lim.max_per_day) return `This account's limit of ${lim.max_per_day} a day for "${def.label}" has been reached.`;
  }
  return null;
}

export type Proposal = { ok: boolean; why?: string; id?: number; preview?: string };

/** Write down what an action would do. Nothing runs. A model may call this; only a person can approve the result. */
export async function proposeAction(accountId: number, by: { kind: "person"; staff: Staff } | { kind: "model" }, conversationId: number, action: string, raw: unknown): Promise<Proposal> {
  const def = (await actionsFor(accountId)).find((a) => a.name === action);
  if (!def) return { ok: false, why: "There is no such action." };
  const checked = checkInput(def, raw);
  if (!checked.input) return { ok: false, why: checked.why };
  const input = checked.input;
  return withAccount(accountId, async (q) => {
    const c = (await q.query(`SELECT id, customer_id FROM conversations WHERE id = $1`, [conversationId])).rows[0];
    if (!c) return { ok: false, why: "There is no such conversation." };
    const customer = c.customer_id ? (await q.query(`SELECT * FROM customers WHERE id = $1`, [c.customer_id])).rows[0] ?? null : null;
    const actor = by.kind === "person" ? { kind: "person" as const, userId: by.staff.userId } : { kind: "model" as const };
    const over = await limitRefusal(q, def, input);
    if (over) { await auditIn(q, accountId, actor, "action_refused", conversationId, { action, why: over }); return { ok: false, why: over }; }
    // The same thing already proposed, running or done on this ticket is not proposed twice.
    const same = (await q.query<{ id: number; status: string }>(`SELECT id, status FROM action_runs WHERE conversation_id = $1 AND action = $2 AND input = $3::jsonb AND status IN ('proposed','running','done') ORDER BY id DESC LIMIT 1`, [conversationId, action, JSON.stringify(input)])).rows[0];
    if (same && def.changes) return { ok: false, why: same.status === "done" ? "That was already done on this ticket." : "That is already waiting for a yes on this ticket.", id: same.id };
    if (same && same.status === "proposed") return { ok: true, id: same.id, preview: def.preview(input, { customer }) };
    const preview = def.preview(input, { customer });
    const id = (await q.query<{ id: number }>(`INSERT INTO action_runs (account_id, conversation_id, action, input, preview, proposed_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
      [accountId, conversationId, action, JSON.stringify(input), preview, by.kind === "person" ? `person:${by.staff.userId}` : "model"])).rows[0].id;
    await auditIn(q, accountId, actor, "action_proposed", conversationId, { runId: id, action, input });
    return { ok: true, id, preview };
  });
}

export type RunOutcome = { ok: boolean; why?: string; said?: string; status?: string };

/** The yes. Runs the proposal exactly as it was written down, once. */
export async function approveAction(staff: Staff, runId: number): Promise<RunOutcome> {
  const claimed = await withAccount(staff.accountId, async (q) => {
    const run = (await q.query(`SELECT * FROM action_runs WHERE id = $1`, [runId])).rows[0];
    if (!run) return { why: "There is no such proposal." };
    if (run.status !== "proposed") return { why: run.status === "done" ? "That was already done." : run.status === "running" ? "That is already running." : "That proposal is no longer waiting." };
    const def = (await actionsForIn(q)).find((a) => a.name === run.action);
    if (!def) return { why: "That action no longer exists." };
    // Limits are checked again at the moment of the yes: the day's count may have filled since it was proposed.
    const over = await limitRefusal(q, def, run.input);
    if (over) { await auditIn(q, staff.accountId, { kind: "person", userId: staff.userId }, "action_refused", run.conversation_id, { runId, why: over }); return { why: over }; }
    // Only one request can move a proposal from "proposed" to "running".
    const got = (await q.query(`UPDATE action_runs SET status = 'running', approved_by = $2, approved_at = now() WHERE id = $1 AND status = 'proposed' RETURNING id`, [runId, staff.userId])).rows[0];
    if (!got) return { why: "That is already running." };
    const c = (await q.query(`SELECT customer_id FROM conversations WHERE id = $1`, [run.conversation_id])).rows[0];
    const customer = c?.customer_id ? (await q.query(`SELECT * FROM customers WHERE id = $1`, [c.customer_id])).rows[0] ?? null : null;
    await auditIn(q, staff.accountId, { kind: "person", userId: staff.userId }, "action_approved", run.conversation_id, { runId, action: run.action });
    return { run, def, customer };
  });
  if ("why" in claimed) return { ok: false, why: claimed.why };
  const { run, def, customer } = claimed;
  const key = crypto.createHash("sha256").update(`${staff.accountId}|${run.conversation_id}|${run.action}|${JSON.stringify(run.input)}`).digest("hex").slice(0, 40);
  const finish = async (status: "done" | "failed", said: string, data: Record<string, unknown> | undefined, action: "action_done" | "action_failed") => {
    await withAccount(staff.accountId, async (q) => {
      await q.query(`UPDATE action_runs SET status = $2, said = $3, result = $4, finished_at = now() WHERE id = $1`, [runId, status, said.slice(0, 1000), data ? JSON.stringify(data) : null]);
      await auditIn(q, staff.accountId, { kind: "person", userId: staff.userId }, action, run.conversation_id, { runId, action: run.action, said: said.slice(0, 300) });
    });
    return { ok: status === "done", said, status, ...(status === "failed" ? { why: said } : {}) };
  };
  try {
    const out = await def.run(run.input, { accountId: staff.accountId, conversationId: run.conversation_id, customer, runId, key });
    const done = await finish("done", out.said, out.data, "action_done");
    await (await import("./events")).emit(staff.accountId, "action.done", { ticket: run.conversation_id, action: run.action, input: run.input, said: out.said });
    return done;
  } catch (e) {
    if (e instanceof SystemRefused) return finish("failed", `It was not done: ${e.message}.`, undefined, "action_failed");
    // No clear answer: for an action that changes something, say so plainly. It is not tried again by itself.
    return finish("failed", def.changes ? `The other system did not answer (${(e as Error).message}), so this may or may not have been done. Check there before trying again.` : `The other system did not answer (${(e as Error).message}).`, undefined, "action_failed");
  }
}

async function actionsForIn(q: Q): Promise<ActionDef[]> {
  return [...BUILT_IN, ...(await q.query(`SELECT name, label, inputs, url FROM custom_actions ORDER BY name`)).rows.map(customDef)];
}

export async function cancelAction(staff: Staff, runId: number): Promise<{ ok: boolean }> {
  return withAccount(staff.accountId, async (q) => {
    const r = (await q.query(`UPDATE action_runs SET status = 'cancelled', finished_at = now() WHERE id = $1 AND status = 'proposed' RETURNING conversation_id`, [runId])).rows[0];
    if (!r) return { ok: false };
    await auditIn(q, staff.accountId, { kind: "person", userId: staff.userId }, "action_cancelled", r.conversation_id, { runId });
    return { ok: true };
  });
}

export async function runsFor(q: Q, conversationId: number) {
  return (await q.query(`SELECT id, action, input, preview, status, proposed_by, approved_by, said, created_at, finished_at FROM action_runs WHERE conversation_id = $1 ORDER BY id`, [conversationId])).rows;
}

export async function saveLimit(staff: Staff, action: string, maxAmount: unknown, maxPerDay: unknown): Promise<{ ok: boolean; why?: string }> {
  if (!(await actionsFor(staff.accountId)).some((a) => a.name === action)) return { ok: false, why: "There is no such action." };
  const amount = maxAmount === null || maxAmount === "" || maxAmount === undefined ? null : Number(maxAmount), perDay = maxPerDay === null || maxPerDay === "" || maxPerDay === undefined ? null : Math.round(Number(maxPerDay));
  if ((amount != null && !(amount >= 0)) || (perDay != null && !(perDay >= 0))) return { ok: false, why: "A limit is a number, zero or more." };
  await withAccount(staff.accountId, async (q) => {
    await q.query(`INSERT INTO action_limits (account_id, action, max_amount, max_per_day) VALUES ($1,$2,$3,$4) ON CONFLICT (account_id, action) DO UPDATE SET max_amount = excluded.max_amount, max_per_day = excluded.max_per_day`, [staff.accountId, action, amount, perDay]);
    await auditIn(q, staff.accountId, { kind: "person", userId: staff.userId }, "limit_saved", null, { action, maxAmount: amount, maxPerDay: perDay });
  });
  return { ok: true };
}

/** When the model read that a customer names an order, and an order system is connected, propose looking it up. It still needs a yes. */
export async function proposeLookup(accountId: number, conversationId: number, order: string | null | undefined): Promise<number | null> {
  if (!order || !(await connectorFor(accountId))) return null;
  const out = await proposeAction(accountId, { kind: "model" }, conversationId, "lookup_order", { order });
  return out.ok ? out.id ?? null : null;
}
