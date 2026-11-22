# Every README claim and its proof

Held by `scripts/check-claims.mjs`: each bullet under "What V1 does" in the README must be a row here, and the named test must exist.

| Claim | Test file | Test name contains |
|---|---|---|
| One command starts a demo with made-up data and no key | `tests/limits-and-model.test.ts` | with no key the whole flow runs and no call leaves the machine |
| Website chat, email and text arrive in one list | `tests/limits-and-model.test.ts` | covers all three channels |
| A model drafts a reply and a person sends, edits or discards it | `tests/desk.test.ts` | each inbound email gets a draft |
| Website chat waits for a person unless the business turns answers on | `tests/reader.test.ts` | a new account's chat gives no AI answer |
| With answers on, the chat answers only from live articles | `tests/webchat.test.ts` | never answers from a draft article |
| When no article covers it, the chat says it does not know | `tests/webchat.test.ts` | says it does not know when no article covers |
| A person can take a chat over and the AI stops | `tests/desk.test.ts` | after a take-over the AI stops answering |
| Nothing goes by email or text without a person's yes | `tests/no-send-without-yes.test.ts` | the door |
| The same message cannot go twice | `tests/send-once.test.ts` | at the same |
| A stop keyword works with no model | `tests/reader.test.ts` | an exact carrier keyword works with no model |
| A stop in any words is honoured when a model reads it | `tests/reader.test.ts` | a stop in words no list holds |
| A message nothing could read goes to a person, with no AI reply | `tests/reader.test.ts` | when the model fails |
| One account cannot see another's data, enforced by the database | `tests/wall.test.ts` | each account reads only its own rows |
| Every step is in an audit trail that shows a later edit | `tests/privacy.test.ts` | detects a changed row |
| Nothing real is sent unless live sending is switched on by name | `tests/no-send-without-yes.test.ts` | catcher |
