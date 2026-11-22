/** The id of the web request being served, so an audit row can say which request asked for the change. */
import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";

const store = new AsyncLocalStorage<string>();
export const withRequestId = <T>(fn: () => T): T => store.run(randomUUID(), fn);
export const requestId = (): string | null => store.getStore() ?? null;
