/**
 * Roles, and the one table that says who may do what. Four roles, each including the ones before it:
 *   read_only  can look
 *   agent      can work tickets: reply, approve, tag, merge, run approved actions
 *   admin      can change how the desk works: knowledge, rules, routing, hours, connections, exports
 *   owner      can add and remove people, change roles, and set sign-in rules
 *
 * Every staff address must match a line in the table. An address with no line is refused for everyone: forgetting
 * to add a rule locks a feature, it never opens one. `tests/roles.test.ts` checks every address has a line.
 */
export const ROLES = ["read_only", "agent", "admin", "owner"] as const;
export type Role = (typeof ROLES)[number];
export const ROLE_LABEL: Record<Role, string> = { read_only: "Read-only", agent: "Agent", admin: "Admin", owner: "Owner" };
const atLeast = (have: string, need: Role): boolean => ROLES.indexOf(have as Role) >= ROLES.indexOf(need);

type Rule = [method: "GET" | "POST" | "*", path: RegExp, needs: Role, what: string];
// Anything the server itself would read as an id: "1.0" and "%31" reach customer 1 too, so they need the same role.
const ID = "[^/]+";
/** Read in order; the first line that matches decides. Paths are relative to /api/desk. */
export const RULES: Rule[] = [
  // Owner only: people and sign-in.
  ["*", /^\/people(\/.*)?$/, "owner", "manage people and roles"],
  ["*", /^\/sso$/, "owner", "set up single sign-on"],
  ["*", /^\/session-rules$/, "owner", "set sign-in rules"],
  // Admin: how the desk works, and anything that takes data out or deletes it.
  ["GET", /^\/audit(\/.*)?$/, "admin", "read the audit trail"],
  ["GET", /^\/export\/.+$/, "admin", "export data"],
  ["*", new RegExp(`^/customers/${ID}/(erase|export)$`), "admin", "delete or export a person's data"],
  ["*", new RegExp(`^/erasures(/${ID}/restore)?$`), "admin", "see and undo erasures during their hold"],
  ["*", /^\/retention$/, "admin", "set how long conversations are kept"],
  ["*", /^\/mailboxes(\/.*)?$/, "admin", "connect a mailbox"],
  ["*", /^\/webhooks$/, "admin", "set up webhooks"],
  ["POST", /^\/import$/, "admin", "import history from another desk"],
  ["POST", /^\/example(\/remove)?$/, "admin", "load or remove an example desk"],
  ["GET", new RegExp(`^/jobs/${ID}$`), "admin", "see how a background job went"],
  ["*", /^\/chat-identity(\/secret)?$/, "admin", "set up checking of signed-in chat visitors"],
  ["*", /^\/api-keys(\/.*)?$/, "admin", "create and revoke API keys"],
  ["POST", /^\/(connector|custom-actions|action-limits)$/, "admin", "connect another system and set limits"],
  ["POST", /^\/(settings|rules|teams|routing-rules|fields|acknowledgement|stop-confirmation|word-list)$/, "admin", "change how the desk works"],
  ["POST", new RegExp(`^/channels/[a-z0-9_]+/line$`), "admin", "set a channel's line"],
  ["POST", new RegExp(`^/articles(/import|/${ID}/restore)?$`), "admin", "change the knowledge base"],
  ["POST", new RegExp(`^/forms(/${ID}/links)?$`), "admin", "upload and link forms"],
  ["POST", /^\/saved-replies$/, "admin", "write saved replies"],
  ["POST", new RegExp(`^/reviews/${ID}/done$`), "admin", "close a review"],
  // Agent: working tickets. Sending and approving are here: a read-only person can never make anything leave.
  ["POST", new RegExp(`^/conversations/${ID}/(reply|draft|takeover|status|assign|priority|tags|notes|viewing|snooze|junk|summary|merge|team|suggestion|actions|article)$`), "agent", "work a ticket"],
  ["POST", new RegExp(`^/drafts/${ID}/(send|discard|undo)$`), "agent", "send or discard a draft"],
  ["POST", new RegExp(`^/actions/${ID}/(approve|cancel)$`), "agent", "approve an action"],
  ["POST", new RegExp(`^/merges/${ID}/undo$`), "agent", "undo a merge"],
  ["POST", new RegExp(`^/customers/${ID}/(merge|fields|opt-out|clear-bounce)$`), "agent", "update a customer"],
  ["POST", new RegExp(`^/saved-replies/${ID}/fill$`), "agent", "use a saved reply"],
  ["POST", new RegExp(`^/forms/${ID}/(preview|attach)$`), "agent", "fill a form"],
  ["POST", new RegExp(`^/messages/${ID}/wrong$`), "agent", "mark an answer as wrong"],
  ["POST", new RegExp(`^/review-samples(/${ID})?$`), "agent", "review answers"],
  ["POST", /^\/(signature|text-size)$/, "agent", "set your signature"],
  ["POST", /^\/try-question$/, "agent", "try a question against the articles"],
  ["POST", /^\/two-step\/(start|confirm|disable)$/, "read_only", "set up your own two-step sign-in"],
  ["POST", /^\/sign-out-everywhere$/, "read_only", "sign yourself out everywhere"],
  ["POST", /^\/my-password$/, "read_only", "change your own password"],
  ["POST", /^\/session\/stay$/, "read_only", "stay signed in"],
  // Read-only: looking. Every remaining GET, except the ones named above.
  ["GET", /^\/.+$/, "read_only", "look"],
];

export function ruleFor(method: string, path: string): Rule | null {
  // The server answers an address in any letter case, so the table is read the same way.
  const clean = path.toLowerCase().replace(/\/+$/, "") || "/";
  return RULES.find(([m, re]) => (m === "*" || m === method) && re.test(clean)) ?? null;
}
/** Null when allowed; otherwise the words to tell the person. */
export function refusal(role: string, method: string, path: string): string | null {
  const rule = ruleFor(method, path);
  if (!rule) return "This is not allowed for anyone: the address has no rule.";
  return atLeast(role, rule[2]) ? null : `Your role (${ROLE_LABEL[role as Role] ?? role}) cannot ${rule[3]}. It needs ${ROLE_LABEL[rule[2]]} or above.`;
}
