export type Conversation = { id: number; channel: string; subject: string | null; status: "open" | "waiting_us" | "waiting_customer" | "solved" | "closed"; priority: "low" | "normal" | "high" | "urgent"; assigned_to: number | null; team_id: number | null; customer_id: number | null; tags: string[]; created_at: string; last_message_at: string };
export type Message = { id: number; conversation_id: number; from: "customer" | "ai" | "person" | "system"; body: string; created_at: string; delivery: string | null };
export type Customer = { id: number; name: string | null; email: string | null; phone: string | null; opted_out_email: boolean; opted_out_text: boolean; created_at: string };
export type Article = { id: number; title: string; body: string; state: "live" | "draft"; version: number; updated_at: string };
export type Draft = { id: number; conversation_id: number; body: string; status: string; created_at: string; sent_to_customer: false };
export type Note = { id: number; conversation_id: number; body: string; created_at: string };
export type Page<T> = { data: T[]; next_after: number | null };
export type PageQuery = { after?: number; limit?: number };
export class InboxError extends Error { status: number; code: string; }
export class InboxClient {
  constructor(options: { url: string; key: string; fetch?: typeof fetch; timeoutMs?: number; retries?: number });
  conversations: {
    list(query?: PageQuery & { status?: Conversation["status"]; channel?: string; customer_id?: number; updated_since?: string | Date }): Promise<Page<Conversation>>;
    all(query?: { status?: Conversation["status"]; channel?: string; customer_id?: number; updated_since?: string | Date; limit?: number }): AsyncIterable<Conversation>;
    get(id: number): Promise<Conversation & { messages: Message[] }>;
    messages(id: number, query?: PageQuery): Promise<Page<Message>>;
    allMessages(id: number): AsyncIterable<Message>;
    file(message: { channel: "email" | "text"; externalId: string; message: string; subject?: string; customer: { name?: string; email?: string; phone?: string } }): Promise<{ conversation_id: number; filed: boolean; sent_to_customer: false }>;
    leaveDraft(id: number, body: string): Promise<Draft>;
    addNote(id: number, body: string): Promise<Note>;
  };
  customers: { list(query?: PageQuery & { email?: string; phone?: string }): Promise<Page<Customer>>; all(query?: { limit?: number }): AsyncIterable<Customer>; get(id: number): Promise<Customer>; findByEmail(email: string): Promise<Customer | null> };
  articles: { list(query?: { state?: "live" | "draft" }): Promise<Page<Article>>; get(id: number): Promise<Article>; create(article: { title: string; body: string; state?: "live" | "draft" }): Promise<Article>; replace(id: number, article: { title: string; body: string; state?: "live" | "draft" }): Promise<Article> };
  request(method: string, path: string, options?: { query?: Record<string, unknown>; body?: unknown }): Promise<any>;
}
