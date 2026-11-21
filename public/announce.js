// What is new in the list since it was last drawn, as one short sentence for a screen reader, or "" when nothing is.
// The list is redrawn every few seconds; reading it all out each time would be unbearable, and saying nothing leaves
// someone who cannot see the screen unaware that a customer wrote. So: one sentence, only when something arrived.
//
// `before` and `now` are the list as drawn: [{ id, who, at, unread, needsPerson }]. `before` is null on the first draw,
// when everything is "new" and nothing is said.
export function whatIsNew(before, now) {
  if (!before) return "";
  const seen = new Map(before.map((c) => [c.id, c]));
  const fresh = now.filter((c) => { const was = seen.get(c.id); return c.unread && (!was || was.at !== c.at); });
  const asking = now.filter((c) => c.needsPerson && !(seen.get(c.id) || {}).needsPerson && !fresh.includes(c));
  const parts = [];
  if (fresh.length === 1) parts.push(`New message from ${fresh[0].who}.`);
  else if (fresh.length > 1) parts.push(`${fresh.length} new messages, from ${fresh.slice(0, 3).map((c) => c.who).join(", ")}${fresh.length > 3 ? " and others" : ""}.`);
  if (asking.length === 1) parts.push(`${asking[0].who} is waiting for a person.`);
  else if (asking.length > 1) parts.push(`${asking.length} conversations are waiting for a person.`);
  return parts.join(" ");
}

// Single-key shortcuts (j, k, e, a and the rest) can be switched off, for people whose speech or switch software
// would otherwise set them off by accident. The choice is kept in this browser.
const KEY = "ibx-single-keys";
export const singleKeysOn = (store = globalThis.localStorage) => { try { return store?.getItem(KEY) !== "off"; } catch { return true; } };
export const setSingleKeys = (on, store = globalThis.localStorage) => { try { store?.setItem(KEY, on ? "on" : "off"); } catch { /* private mode */ } return on; };
