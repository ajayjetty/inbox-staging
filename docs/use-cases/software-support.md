# Use case: a software company's support team with a large help center

An enterprise-side example. The company and its numbers are made up; nothing here is a measurement.

## The situation

A company sells accounting software. Its help center has several hundred articles. A team of support agents answers email and website chat. Most questions are covered by an article the customer did not find. The team wants help with the repetitive answers, but one wrong answer about tax or payroll is a real problem, so nothing may be sent that a person has not read.

## How Inbox fits

| Need | What Inbox does today | Where |
|---|---|---|
| Bring the help center in | Import Markdown, text and PDF files, or one web page at a time. Imports arrive as drafts | Knowledge tab; `src/server/imports.ts` |
| Keep a record of every change to an article | Versions, with who saved each, and restore | `tests/knowledge.test.ts` |
| Answers must come from the help center | The answerer is given only the passages found, and names the article on every answer and draft | `src/server/answerer.ts` |
| A model must not add to the article | Each sentence of a real model's answer is checked against the passage; an added claim or number is refused (chat) or flagged (draft) | task 49 |
| Some topics are never for the AI | "Always a person" list: tax advice, complaints, legal | Setup tab; task 54 |
| Phrases legal has banned | "Never say" list, enforced in code | task 54 |
| Agents read before anything is sent | Email replies are drafts until an agent presses Send | `src/server/sendDoor.ts` |
| Two agents on one ticket | Each sees the other; only one reply goes without a warning | task 35 |
| Find out what the help center is missing | Gap list grouped by question; "this answer was wrong" review list | tasks 51, 52 |
| Measure before trusting | `npm run eval` on your own question set | task 50 |
| Use the company's own model contract, or a local model | Anthropic's API, or any server that speaks the chat completions shape | task 57 |
| Keep customers apart when hosting for several brands | The wall between accounts, in the database, on by default | `tests/wall.test.ts` |

## A sensible first month

1. Import the 30 most visited articles. Read each draft and make it live.
2. Write 50 real questions from last month's tickets into a copy of `docs/eval/questions.json`. Run `npm run eval`. Fix the articles the misses point to.
3. Switch the website chat to "every chat answer waits for a person's yes" on the Setup tab. Agents approve chat answers for two weeks and press "This answer was wrong" when one is.
4. Look at the gap list every Friday. Write the top five articles.
5. When the wrong-answer list has been empty for a while, decide whether the chat may answer from live articles by itself.

## What is missing for this team today

Stated plainly, from `KNOWN_ISSUES.md`:

- No single sign-on, roles or two-step sign-in (roadmap, August).
- No reply-time targets, teams or routing rules (March).
- Importing is one file or one page at a time. There is no crawler and no sync with an existing help center.
- No public API or importer from another desk (September).
- No reports beyond the lists above (July).
- Nobody has run Inbox against a real model or a real mail carrier yet.

A team this size should treat Inbox today as something to evaluate on a copy of its data, not to move to.
