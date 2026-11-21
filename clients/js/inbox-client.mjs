// A client for the Inbox public API. One file, no dependencies. Works in Node 18+ and in any runtime with fetch.
//
//   import { InboxClient } from "./inbox-client.mjs";
//   const inbox = new InboxClient({ url: "https://your-inbox.example", key: process.env.INBOX_KEY });
//   for await (const c of inbox.conversations.all({ status: "open" })) console.log(c.id, c.subject);
//   await inbox.conversations.leaveDraft(42, "Hello, yes, we have two in stock.");
//
// There is no method that sends to a customer, because the API has none. A draft waits in the desk for a person's yes.
// Keep the key on a server. Never put it in a web page.

export class InboxError extends Error {
  /** @param {number} status @param {string} code @param {string} message */
  constructor(status, code, message) { super(message); this.name = "InboxError"; this.status = status; this.code = code; }
}

export class InboxClient {
  /**
   * @param {{ url: string, key: string, fetch?: typeof fetch, timeoutMs?: number, retries?: number }} options
   *   url: where your Inbox runs. key: an API key made in the desk. retries: how many times to wait and try again
   *   when the server says "too many requests" (default 2).
   */
  constructor({ url, key, fetch: fetchFn, timeoutMs = 20000, retries = 2 } = {}) {
    if (!url) throw new Error("InboxClient needs the url of your Inbox.");
    if (!key) throw new Error("InboxClient needs an API key.");
    this.base = String(url).replace(/\/+$/, "") + "/api/v1";
    this.key = key; this.fetch = fetchFn ?? globalThis.fetch; this.timeoutMs = timeoutMs; this.retries = retries;
    if (typeof this.fetch !== "function") throw new Error("This runtime has no fetch. Pass one in.");

    const page = (path) => ({
      /** One page. Pass `after` from the page before (`next_after`). */
      list: (query = {}) => this.request("GET", path, { query }),
      /** Every item, page by page, as an async iterator. */
      all: (query = {}) => this.#all(path, query),
    });
    this.conversations = {
      ...page("/conversations"),
      /** One conversation with its most recent messages. */
      get: async (id) => this.request("GET", `/conversations/${num(id)}`),
      messages: async (id, query = {}) => this.request("GET", `/conversations/${num(id)}/messages`, { query }),
      allMessages: (id) => this.#all(() => `/conversations/${num(id)}/messages`, {}),
      /**
       * File a customer's message that reached you somewhere else. Nothing is sent. Safe to retry with the same externalId.
       * @param {{ channel: "email"|"text", externalId: string, message: string, subject?: string, customer: { name?: string, email?: string, phone?: string } }} m
       */
      file: (m) => this.request("POST", "/conversations", { body: { channel: m.channel, external_id: m.externalId, message: m.message, subject: m.subject, customer: m.customer } }),
      /** Leave a suggested reply. It waits in the desk for a person's yes. */
      leaveDraft: async (id, body) => this.request("POST", `/conversations/${num(id)}/drafts`, { body: { body } }),
      /** Add an internal note. It is never sent or shown to the customer. */
      addNote: async (id, body) => this.request("POST", `/conversations/${num(id)}/notes`, { body: { body } }),
    };
    this.customers = {
      ...page("/customers"),
      get: async (id) => this.request("GET", `/customers/${num(id)}`),
      /** The customer with this exact email address, or null. */
      findByEmail: async (email) => (await this.request("GET", "/customers", { query: { email } })).data[0] ?? null,
    };
    this.articles = {
      /** All articles in one answer. Pass { state: "live" } or { state: "draft" } to narrow it. */
      list: (query = {}) => this.request("GET", "/articles", { query }),
      get: async (id) => this.request("GET", `/articles/${num(id)}`),
      /** @param {{ title: string, body: string, state?: "live"|"draft" }} article */
      create: (article) => this.request("POST", "/articles", { body: article }),
      /** Replace an article. The version before is kept in the desk. */
      replace: async (id, article) => this.request("PUT", `/articles/${num(id)}`, { body: article }),
    };
  }

  async *#all(path, query) {
    let after = query.after ?? 0;
    for (;;) {
      const pageOf = await this.request("GET", typeof path === "function" ? path() : path, { query: { ...query, after } });
      for (const item of pageOf.data) yield item;
      if (pageOf.next_after == null) return;
      after = pageOf.next_after;
    }
  }

  /** The call under every method. Throws InboxError with the server's own words when the answer is not a success. */
  async request(method, path, { query, body } = {}) {
    const url = new URL(this.base + path);
    for (const [k, v] of Object.entries(query ?? {})) if (v !== undefined && v !== null && v !== "") url.searchParams.set(k, v instanceof Date ? v.toISOString() : String(v));
    for (let attempt = 0; ; attempt++) {
      let res;
      try {
        res = await this.fetch(url, { method, headers: { authorization: `Bearer ${this.key}`, ...(body === undefined ? {} : { "content-type": "application/json" }) }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(this.timeoutMs) });
      } catch (e) { throw new InboxError(0, "network", `Could not reach Inbox at ${this.base}: ${e?.message ?? e}`); }
      const data = await res.json().catch(() => null);
      if (res.ok) return data;
      // Only a read is tried again by itself. A write is left to the caller, who knows whether it is safe to repeat.
      if (res.status === 429 && method === "GET" && attempt < this.retries) { await new Promise((r) => setTimeout(r, 500 * 2 ** attempt)); continue; }
      throw new InboxError(res.status, data?.error?.code ?? "error", data?.error?.message ?? `Inbox answered ${res.status}.`);
    }
  }
}

function num(id) { const n = Number(id); if (!Number.isInteger(n) || n < 1) throw new InboxError(0, "bad_request", "An id is a whole number above zero."); return n; }
