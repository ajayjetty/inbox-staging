# A regulated team: every send approved and logged

**Who this is for.** A support or client-service team inside a firm where what is said to a customer is itself regulated: a lender, an insurer, a utility, a public office. A wrong sentence is not an embarrassment; it is a finding. The team wants the speed of drafted replies and cannot accept a system that sends on its own.

This is a made-up example. The firm, people and messages are invented.

## The setting

Northgate Mutual (invented) has eight people answering policy holders by email and website chat. Their compliance officer has three rules: nothing reaches a customer that a named person did not approve; it must be possible to show, months later, exactly what was sent and who approved it; and personal data is not kept longer than the firm's schedule says.

## How Inbox is set up for them

| Their rule | Setting | What enforces it |
|---|---|---|
| A named person approves every message | Setup: website chat set to "Every chat answer waits for a person's yes". Email and text always wait | One function sends. It refuses without a yes recorded for those exact words and that person. `tests/no-send-without-yes.test.ts` |
| The same message cannot go twice | Nothing to set | A send-once record keyed on the recipient and the words. `tests/send-once.test.ts` |
| Some subjects never get an AI draft | Setup: "Always a person" lists complaint, claim denied, bereavement, legal | A message that mentions one gets no AI answer on chat and no AI draft on email or text; it is marked for a person. `tests/quality.test.ts`, `tests/example-desks.test.ts` |
| The AI states only what is in approved text | Knowledge: only live articles are used; each has versions | An answer sentence with no supporting passage is refused. `tests/knowledge.test.ts`, `tests/quality.test.ts` |
| Only trained staff approve | People and security: agents reply; a read-only role for compliance; admins change rules | One rule table; an address with no rule is refused for everyone. `tests/roles.test.ts` |
| Sign-in through the firm's own system, with a time-out | Single sign-on required; idle time-out of 30 minutes; office networks only | `tests/roles.test.ts` |
| Show what was sent and who said yes | Audit trail: message in, draft made, approved by, sent, refused, each with who and when | Rows are chained by hash; the check names a changed row. `tests/privacy.test.ts` |
| Keep data for the scheduled time only | People and security: conversations kept for the number of days the schedule gives | `tests/privacy.test.ts` (fake clock) |
| A policy holder asks for their data, or for deletion | Customer page: download everything; delete with a receipt | `tests/privacy.test.ts` |
| Card numbers must not sit in the desk | Nothing to set | Removed before storing and before any model call. `tests/privacy.test.ts` |

## A morning on this desk

A policy holder writes that a direct debit was taken twice and pastes a card number. The message is stored with "[card number removed]". The word "claim" is not in it, so a draft is made from the article "Duplicate payments". Dana, an agent, reads it, changes one sentence and presses Send. The trail now has: message in; draft made, with the article it drew on; approved by Dana; sent. The words that went out are in the conversation and under Sent. The compliance officer, with the read-only role, can open the conversation and the trail and can send nothing.

The next message says "I want to make a complaint". No draft appears. A routing rule sends it to the complaints team, with a note that the AI stepped back and why.

At month end the compliance officer presses "Check the trail has not been changed", downloads the trail, and files the end value with the month's records. Next month's check starts from a trail that must still contain it.

## What this does not give them

- **It is not a records system of record.** The audit chain finds quiet edits; it does not stop someone who controls the server from rebuilding it. Keeping the monthly end value elsewhere is what makes that visible.
- **Retention deletes; it does not archive.** If the schedule says "keep seven years, then delete", set the time to seven years. If it says "move to an archive after one", that is not built.
- **No legal hold.** A conversation under dispute cannot be marked to survive retention. Until that exists, leave it open: open conversations are never deleted.
- **No four-eyes approval.** One person's yes sends. A second approver for some subjects is not built.
- **Not assessed** against any regulator's rules, and no outside review has been done (`docs/security/review.md`).
- **Proven only on made-up data,** with a stand-in model, a local mail catcher and a local sign-in server. See `KNOWN_ISSUES.md`, and item 42 for the gaps above.

## Try it

`npm run demo`, sign in, then walk steps 5 to 9 and 63 to 69 of `MANUAL_TEST.md`.
