/** The description of the public API (OpenAPI 3.0), built from the same list of addresses the server registers. */
import { API_BASE, API_ROUTES } from "./publicApi";

type S = Record<string, unknown>;
const str = (description?: string, extra: S = {}): S => ({ type: "string", ...(description ? { description } : {}), ...extra });
const int = (description?: string, extra: S = {}): S => ({ type: "integer", ...(description ? { description } : {}), ...extra });
const nullable = (s: S): S => ({ ...s, nullable: true });
const when = (description: string): S => ({ type: "string", format: "date-time", description });
const obj = (properties: Record<string, S>, required: string[] = Object.keys(properties), description?: string): S => ({ type: "object", ...(description ? { description } : {}), ...(required.length ? { required } : {}), properties, additionalProperties: false });
const ref = (name: string): S => ({ $ref: `#/components/schemas/${name}` });
const list = (item: string, paged = true): S => obj({ data: { type: "array", items: ref(item) }, next_after: nullable(int(paged ? "Pass this as `after` to read the next page. Null on the last page." : "Always null: this list is not paged.")) });

const conversation = {
  id: int(), channel: str("email, text, web, or the name of a channel plug-in"), subject: nullable(str()),
  status: str(undefined, { enum: ["open", "waiting_us", "waiting_customer", "solved", "closed"] }), priority: str(undefined, { enum: ["low", "normal", "high", "urgent"] }),
  assigned_to: nullable(int("The id of the person it is assigned to")), team_id: nullable(int()), customer_id: nullable(int()),
  tags: { type: "array", items: str() }, created_at: when("When it started"), last_message_at: when("When the last message arrived or was sent"),
};

export const SCHEMAS: Record<string, S> = {
  Error: obj({ error: obj({ code: str(undefined, { enum: ["bad_request", "unauthorized", "forbidden", "not_found", "too_many_requests", "server_error"] }), message: str("In plain words, for a person") }) }),
  Conversation: obj(conversation),
  Message: obj({ id: int(), conversation_id: int(), from: str("Who wrote it. `ai` is an answer given by the AI on website chat; `person` is a member of staff; `system` is a line the desk added.", { enum: ["customer", "ai", "person", "system"] }), body: str(), created_at: when("When it was stored"), delivery: nullable(str("For a sent text or message: what the carrier last reported")) }),
  ConversationWithMessages: obj({ ...conversation, messages: { type: "array", items: ref("Message") } }),
  ConversationList: list("Conversation"),
  MessageList: list("Message"),
  Customer: obj({ id: int(), name: nullable(str()), email: nullable(str()), phone: nullable(str()), opted_out_email: { type: "boolean", description: "They asked not to be emailed. The desk will refuse to email them." }, opted_out_text: { type: "boolean", description: "They asked not to be texted." }, created_at: when("When they were first seen") }),
  CustomerList: list("Customer"),
  Article: obj({ id: int(), title: str(), body: str(), state: str("Only live articles are used to answer customers", { enum: ["live", "draft"] }), version: int("Goes up by one on every save"), updated_at: when("When it was last saved") }),
  ArticleList: list("Article", false),
  ArticleInput: obj({ title: str(undefined, { maxLength: 200 }), body: str(undefined, { maxLength: 200000 }), state: str("Defaults to live", { enum: ["live", "draft"] }) }, ["title", "body"]),
  NewConversation: obj({
    channel: str("How a reply would reach the customer", { enum: ["email", "text"] }), external_id: str("Your own id for this message. Sending it again files nothing.", { maxLength: 200 }),
    message: str("What the customer wrote", { maxLength: 20000 }), subject: str(undefined, { maxLength: 200 }),
    customer: obj({ name: str(undefined, { maxLength: 120 }), email: str("Needed for the email channel", { maxLength: 320 }), phone: str("Needed for the text channel, with its country code", { maxLength: 40 }) }, []),
  }, ["channel", "external_id", "message", "customer"]),
  Filed: obj({ conversation_id: int(), filed: { type: "boolean", description: "False when this external_id was already filed" }, sent_to_customer: { type: "boolean", enum: [false], description: "Always false. This API sends nothing to customers." } }),
  NewNote: obj({ body: str(undefined, { maxLength: 5000 }) }),
  Note: obj({ id: int(), conversation_id: int(), body: str(), created_at: when("When it was added") }),
  NewDraft: obj({ body: str("The words of the suggested reply", { maxLength: 10000 }) }),
  Draft: obj({ id: int(), conversation_id: int(), body: str(), status: str("`waiting` means it is waiting for a person's yes", { enum: ["waiting", "scheduled", "sent", "discarded", "superseded", "refused"] }), created_at: when("When it was left"), sent_to_customer: { type: "boolean", enum: [false], description: "Always false. A person sends it from the desk, or does not." } }),
};

const QUERY: Record<string, S> = {
  after: { name: "after", in: "query", description: "Return items with an id above this. Use `next_after` from the page before.", schema: { type: "integer", minimum: 0, default: 0 } },
  limit: { name: "limit", in: "query", description: "How many to return", schema: { type: "integer", minimum: 1, maximum: 100, default: 50 } },
  status: { name: "status", in: "query", schema: { type: "string", enum: ["open", "waiting_us", "waiting_customer", "solved", "closed"] } },
  channel: { name: "channel", in: "query", schema: { type: "string" } },
  customer_id: { name: "customer_id", in: "query", schema: { type: "integer" } },
  updated_since: { name: "updated_since", in: "query", description: "Only conversations with a message at or after this time", schema: { type: "string", format: "date-time" } },
  email: { name: "email", in: "query", description: "Exact match, any case", schema: { type: "string" } },
  phone: { name: "phone", in: "query", description: "With its country code", schema: { type: "string" } },
  state: { name: "state", in: "query", schema: { type: "string", enum: ["live", "draft"] } },
};

const errorAnswer = (description: string): S => ({ description, content: { "application/json": { schema: ref("Error") } } });

export function buildSpec(): S {
  const paths: Record<string, Record<string, S>> = {};
  for (const r of API_ROUTES) {
    const path = r.path.replace(/:([a-z_]+)/g, "{$1}");
    const params: S[] = [...r.path.matchAll(/:([a-z_]+)/g)].map((m) => ({ name: m[1], in: "path", required: true, schema: { type: "integer", minimum: 1 } }));
    for (const q of r.query ?? []) params.push(QUERY[q]);
    (paths[path] ??= {})[r.method] = {
      operationId: `${r.method}${r.path.replace(/[/:]+([a-z_]+)/g, (_m, w: string) => w.charAt(0).toUpperCase() + w.slice(1))}`,
      summary: r.summary, ...(r.description ? { description: r.description } : {}),
      tags: [r.path.split("/")[1]], security: [{ key: [] }], "x-scope": r.scope,
      ...(params.length ? { parameters: params } : {}),
      ...(r.body ? { requestBody: { required: true, content: { "application/json": { schema: ref(r.body) } } } } : {}),
      responses: {
        [String(r.status ?? 200)]: { description: "Done", content: { "application/json": { schema: ref(r.returns) } } },
        "400": errorAnswer("Something in the request could not be read"), "401": errorAnswer("The key is missing, wrong or switched off"),
        "403": errorAnswer(`The key may not ${r.scope}`), ...(r.path.includes(":") ? { "404": errorAnswer("There is no such item on this account") } : {}),
        "429": errorAnswer("Too many requests"),
      },
    };
  }
  return {
    openapi: "3.0.3",
    info: {
      title: "Inbox API", version: "1.0.0", license: { name: "MIT" },
      description: "Read conversations, customers and knowledge articles; write articles; file a customer's message from another system; add an internal note; leave a drafted reply.\n\nThis API cannot send anything to a customer. A reply left here is a draft that waits in the desk for a person's yes.\n\nEach key belongs to one account and sees only that account. A key is made in the desk under People and security, is shown once, and may `read`, `write`, or `draft_only`: a `draft_only` key may do what a writing key does except change what customers are told (it can write articles only as drafts, and cannot touch a live one). A key can be given an end date. A key may make 300 requests a minute. Request bodies are JSON, up to 200 kB.",
    },
    servers: [{ url: API_BASE, description: "On your own install" }],
    tags: [{ name: "conversations" }, { name: "customers" }, { name: "articles" }],
    paths,
    components: { securitySchemes: { key: { type: "http", scheme: "bearer", description: "Authorization: Bearer ibx_..." } }, schemas: SCHEMAS },
  };
}

/** The reference page, in plain words, from the same description. */
export function buildReference(): string {
  const spec = buildSpec() as any, out: string[] = [];
  out.push("# Inbox API reference", "", "Made from `docs/api/openapi.json` by `npm run api-docs`. Do not edit by hand.", "", spec.info.description, "",
    "## Calling it", "", "```bash", `curl -H "Authorization: Bearer $INBOX_KEY" http://localhost:4100${API_BASE}/conversations?limit=5`, "```", "",
    "An error is always `{ \"error\": { \"code\": \"...\", \"message\": \"...\" } }` with a status of 400, 401, 403, 404, 429 or 500.", "",
    "Lists are read a page at a time: pass `next_after` from one answer as `after` in the next call, until it is null.", "", "## Addresses", "");
  const fields = (name: string): string[] => {
    const s = spec.components.schemas[name];
    return Object.entries(s.properties as Record<string, any>).map(([k, v]) => {
      const kind = v.$ref ? v.$ref.split("/").pop() : v.type === "array" ? `list of ${v.items.$ref ? v.items.$ref.split("/").pop() : v.items.type}` : v.type === "object" ? `object (${Object.keys(v.properties).join(", ")})` : v.enum ? v.enum.map((e: unknown) => `\`${e}\``).join(" or ") : v.format === "date-time" ? "date and time" : v.type;
      return `| \`${k}\` | ${kind}${v.nullable ? ", or null" : ""} | ${(s.required ?? []).includes(k) ? "yes" : "no"} | ${v.description ?? ""} |`;
    });
  };
  for (const r of API_ROUTES) {
    out.push(`### ${r.summary}`, "", `\`${r.method.toUpperCase()} ${API_BASE}${r.path}\`  (the key must be allowed to **${r.scope}**)`, "");
    if (r.description) out.push(r.description, "");
    if (r.query?.length) out.push("Query: " + r.query.map((q) => `\`${q}\`${(QUERY[q] as any).description ? ` (${(QUERY[q] as any).description})` : ""}`).join(", ") + ".", "");
    if (r.body) out.push(`Send (\`${r.body}\`):`, "", "| Field | Kind | Needed | Notes |", "|---|---|---|---|", ...fields(r.body), "");
    out.push(`Returns \`${r.returns}\` with status ${r.status ?? 200}.`, "");
  }
  out.push("## What comes back", "");
  for (const name of Object.keys(SCHEMAS).filter((n) => !["ArticleInput", "NewConversation", "NewNote", "NewDraft"].includes(n))) out.push(`### ${name}`, "", "| Field | Kind | Always there | Notes |", "|---|---|---|---|", ...fields(name), "");
  return out.join("\n");
}
