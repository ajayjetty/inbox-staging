# Inbox API reference

Made from `docs/api/openapi.json` by `npm run api-docs`. Do not edit by hand.

Read conversations, customers and knowledge articles; write articles; file a customer's message from another system; add an internal note; leave a drafted reply.

This API cannot send anything to a customer. A reply left here is a draft that waits in the desk for a person's yes.

Each key belongs to one account and sees only that account. A key is made in the desk under People and security, is shown once, and may `read`, `write`, or `draft_only`: a `draft_only` key may do what a writing key does except change what customers are told (it can write articles only as drafts, and cannot touch a live one). A key can be given an end date. A key may make 300 requests a minute. Request bodies are JSON, up to 200 kB.

## Calling it

```bash
curl -H "Authorization: Bearer $INBOX_KEY" http://localhost:4100/api/v1/conversations?limit=5
```

An error is always `{ "error": { "code": "...", "message": "..." } }` with a status of 400, 401, 403, 404, 429 or 500.

Lists are read a page at a time: pass `next_after` from one answer as `after` in the next call, until it is null.

## Addresses

### List conversations

`GET /api/v1/conversations`  (the key must be allowed to **read**)

Oldest first by id. Merged-away and junk conversations are left out.

Query: `after` (Return items with an id above this. Use `next_after` from the page before.), `limit` (How many to return), `status`, `channel`, `customer_id`, `updated_since` (Only conversations with a message at or after this time).

Returns `ConversationList` with status 200.

### File a customer's message from another system

`POST /api/v1/conversations`  (the key must be allowed to **write**)

Use this when a customer wrote to you somewhere else (a form, a marketplace, another tool) and the message should be answered from the desk. The message is filed as coming from the customer, a draft reply is made, and nothing is sent. Sending the same external_id again files nothing and returns the first result, so a retry is safe. A later message from the same email address or phone number joins the same conversation.

Send (`NewConversation`):

| Field | Kind | Needed | Notes |
|---|---|---|---|
| `channel` | `email` or `text` | yes | How a reply would reach the customer |
| `external_id` | string | yes | Your own id for this message. Sending it again files nothing. |
| `message` | string | yes | What the customer wrote |
| `subject` | string | no |  |
| `customer` | object (name, email, phone) | yes |  |

Returns `Filed` with status 201.

### Read one conversation with its messages

`GET /api/v1/conversations/:id`  (the key must be allowed to **read**)

Up to the 200 most recent messages. Internal notes are not included.

Returns `ConversationWithMessages` with status 200.

### List a conversation's messages

`GET /api/v1/conversations/:id/messages`  (the key must be allowed to **read**)

Query: `after` (Return items with an id above this. Use `next_after` from the page before.), `limit` (How many to return).

Returns `MessageList` with status 200.

### Add an internal note

`POST /api/v1/conversations/:id/notes`  (the key must be allowed to **write**)

A note is for staff. It is never sent and never shown to the customer.

Send (`NewNote`):

| Field | Kind | Needed | Notes |
|---|---|---|---|
| `body` | string | yes |  |

Returns `Note` with status 201.

### Leave a drafted reply for a person to approve

`POST /api/v1/conversations/:id/drafts`  (the key must be allowed to **write**)

The draft waits in the desk. A person reads it, may change it, and presses Send, or discards it. This call sends nothing, and there is no call that does.

Send (`NewDraft`):

| Field | Kind | Needed | Notes |
|---|---|---|---|
| `body` | string | yes | The words of the suggested reply |

Returns `Draft` with status 201.

### List customers

`GET /api/v1/customers`  (the key must be allowed to **read**)

Query: `after` (Return items with an id above this. Use `next_after` from the page before.), `limit` (How many to return), `email` (Exact match, any case), `phone` (With its country code).

Returns `CustomerList` with status 200.

### Read one customer

`GET /api/v1/customers/:id`  (the key must be allowed to **read**)

Returns `Customer` with status 200.

### List knowledge articles

`GET /api/v1/articles`  (the key must be allowed to **read**)

All of them in one answer, drafts included. Only live articles are used to answer customers.

Query: `state`.

Returns `ArticleList` with status 200.

### Create an article

`POST /api/v1/articles`  (the key must be allowed to **write**)

Send (`ArticleInput`):

| Field | Kind | Needed | Notes |
|---|---|---|---|
| `title` | string | yes |  |
| `body` | string | yes |  |
| `state` | `live` or `draft` | no | Defaults to live |

Returns `Article` with status 201.

### Read one article

`GET /api/v1/articles/:id`  (the key must be allowed to **read**)

Returns `Article` with status 200.

### Replace an article

`PUT /api/v1/articles/:id`  (the key must be allowed to **write**)

The version before is kept and can be restored in the desk.

Send (`ArticleInput`):

| Field | Kind | Needed | Notes |
|---|---|---|---|
| `title` | string | yes |  |
| `body` | string | yes |  |
| `state` | `live` or `draft` | no | Defaults to live |

Returns `Article` with status 200.

## What comes back

### Error

| Field | Kind | Always there | Notes |
|---|---|---|---|
| `error` | object (code, message) | yes |  |

### Conversation

| Field | Kind | Always there | Notes |
|---|---|---|---|
| `id` | integer | yes |  |
| `channel` | string | yes | email, text, web, or the name of a channel plug-in |
| `subject` | string, or null | yes |  |
| `status` | `open` or `waiting_us` or `waiting_customer` or `solved` or `closed` | yes |  |
| `priority` | `low` or `normal` or `high` or `urgent` | yes |  |
| `assigned_to` | integer, or null | yes | The id of the person it is assigned to |
| `team_id` | integer, or null | yes |  |
| `customer_id` | integer, or null | yes |  |
| `tags` | list of string | yes |  |
| `created_at` | date and time | yes | When it started |
| `last_message_at` | date and time | yes | When the last message arrived or was sent |

### Message

| Field | Kind | Always there | Notes |
|---|---|---|---|
| `id` | integer | yes |  |
| `conversation_id` | integer | yes |  |
| `from` | `customer` or `ai` or `person` or `system` | yes | Who wrote it. `ai` is an answer given by the AI on website chat; `person` is a member of staff; `system` is a line the desk added. |
| `body` | string | yes |  |
| `created_at` | date and time | yes | When it was stored |
| `delivery` | string, or null | yes | For a sent text or message: what the carrier last reported |

### ConversationWithMessages

| Field | Kind | Always there | Notes |
|---|---|---|---|
| `id` | integer | yes |  |
| `channel` | string | yes | email, text, web, or the name of a channel plug-in |
| `subject` | string, or null | yes |  |
| `status` | `open` or `waiting_us` or `waiting_customer` or `solved` or `closed` | yes |  |
| `priority` | `low` or `normal` or `high` or `urgent` | yes |  |
| `assigned_to` | integer, or null | yes | The id of the person it is assigned to |
| `team_id` | integer, or null | yes |  |
| `customer_id` | integer, or null | yes |  |
| `tags` | list of string | yes |  |
| `created_at` | date and time | yes | When it started |
| `last_message_at` | date and time | yes | When the last message arrived or was sent |
| `messages` | list of Message | yes |  |

### ConversationList

| Field | Kind | Always there | Notes |
|---|---|---|---|
| `data` | list of Conversation | yes |  |
| `next_after` | integer, or null | yes | Pass this as `after` to read the next page. Null on the last page. |

### MessageList

| Field | Kind | Always there | Notes |
|---|---|---|---|
| `data` | list of Message | yes |  |
| `next_after` | integer, or null | yes | Pass this as `after` to read the next page. Null on the last page. |

### Customer

| Field | Kind | Always there | Notes |
|---|---|---|---|
| `id` | integer | yes |  |
| `name` | string, or null | yes |  |
| `email` | string, or null | yes |  |
| `phone` | string, or null | yes |  |
| `opted_out_email` | boolean | yes | They asked not to be emailed. The desk will refuse to email them. |
| `opted_out_text` | boolean | yes | They asked not to be texted. |
| `created_at` | date and time | yes | When they were first seen |

### CustomerList

| Field | Kind | Always there | Notes |
|---|---|---|---|
| `data` | list of Customer | yes |  |
| `next_after` | integer, or null | yes | Pass this as `after` to read the next page. Null on the last page. |

### Article

| Field | Kind | Always there | Notes |
|---|---|---|---|
| `id` | integer | yes |  |
| `title` | string | yes |  |
| `body` | string | yes |  |
| `state` | `live` or `draft` | yes | Only live articles are used to answer customers |
| `version` | integer | yes | Goes up by one on every save |
| `updated_at` | date and time | yes | When it was last saved |

### ArticleList

| Field | Kind | Always there | Notes |
|---|---|---|---|
| `data` | list of Article | yes |  |
| `next_after` | integer, or null | yes | Always null: this list is not paged. |

### Filed

| Field | Kind | Always there | Notes |
|---|---|---|---|
| `conversation_id` | integer | yes |  |
| `filed` | boolean | yes | False when this external_id was already filed |
| `sent_to_customer` | `false` | yes | Always false. This API sends nothing to customers. |

### Note

| Field | Kind | Always there | Notes |
|---|---|---|---|
| `id` | integer | yes |  |
| `conversation_id` | integer | yes |  |
| `body` | string | yes |  |
| `created_at` | date and time | yes | When it was added |

### Draft

| Field | Kind | Always there | Notes |
|---|---|---|---|
| `id` | integer | yes |  |
| `conversation_id` | integer | yes |  |
| `body` | string | yes |  |
| `status` | `waiting` or `scheduled` or `sent` or `discarded` or `superseded` or `refused` | yes | `waiting` means it is waiting for a person's yes |
| `created_at` | date and time | yes | When it was left |
| `sent_to_customer` | `false` | yes | Always false. A person sends it from the desk, or does not. |

