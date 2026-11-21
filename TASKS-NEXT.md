# The next list: tasks 201 to 240

> **On hold.** No task here is worked on until V1 passes its gate (`VERSIONS.md`). The twelve marked `[~]` were built before that rule and do not count.

The first 200 tasks are in `TASKS.md`. This list is written from `KNOWN_ISSUES.md` and the open findings in `docs/security/review.md` and `docs/accessibility.md`, as the standing order asks: when one list is done, write the next and keep building. Everything here is a target, and the owner changes the order as they see fit.

Same rules as before. Each task has a proof. A task is ticked when the proof exists. Nothing is sent to a real person, nothing is published, and a task that needs a key, a carrier, a host or the owner is skipped and listed in `STATUS.md`.

## Close what the reviews left open (201 to 212)

- [~] 201. [code] Proper dialogs in place of the browser's confirm, prompt and alert boxes (delete a person, merge, opt out, tags). From accessibility finding 8. Proof: test that no `confirm(`, `prompt(` or `alert(` is left in the screen code; keyboard walk.
- [~] 202. [code] A warning before a session ends from idleness, with a way to stay signed in. From accessibility finding 9. Proof: test with a fake clock.
- [~] 203. [code] Announce a new message or alert to screen readers once, without speaking on every refresh. From accessibility finding 15. Proof: test that the live region changes only when something new arrived.
- [~] 204. [code] Let a person switch single-key shortcuts off. From accessibility finding 14. Proof: test.
- [~] 205. [code] A longer minimum for visitor keys, and a refusal of weak ones. From security finding F9. Proof: test.
- [~] 206. [code] A time on inbound mail signatures, so a captured post cannot be replayed later. From security finding F10. Proof: test that an old signed post is refused.
- [ ] 207. [code] Rate limits kept in the database when a Postgres server is used, so more than one process shares them. From security finding F12 and known issue 18. Proof: test with two limiters on one database.
- [~] 208. [code] An API key that may write articles only as drafts. From security finding F20. Proof: test that such a key cannot make an article live.
- [~] 209. [code] An end date on API keys, and a list of what each key did. From known issue 44. Proof: test.
- [ ] 210. [code] The rest of the desk's labels through the label table, with sentences that carry a number or a name. From known issue 52. Proof: the coverage test at 100 percent of fixed labels.
- [ ] 211. [code] Server messages (refusals, errors) in the language the person chose. From accessibility finding 16. Proof: test in two languages.
- [ ] 212. [test] The accessibility walk repeated on the public chat, the plain chat page and the help page. Proof: findings added to `docs/accessibility.md`.

## Make answers better (213 to 220)

- [~] 213. [code] Search that finds "money back" for "refund": a word list of the account's own (synonyms), editable on the Knowledge page. From known issue 8. Proof: the demo's "Can I return a helmet?" and "Can I get a refund?" answered, with the wrong-answer count on the question set still zero.
- [ ] 214. [code] Search by meaning with no outside server: a small local embedding model as an optional package. Proof: the question set scored with and without it, both written down.
- [ ] 215. [test] The question set doubled to 80, with questions written by someone other than the article writer where possible. Proof: `docs/eval/latest.md`.
- [~] 216. [code] A support check that catches a sentence saying the opposite of the article ("can" for "cannot"). From known issue 10. Proof: a test set of twenty reversed sentences, all caught.
- [ ] 217. [code] Website chat that keeps to the visitor's language for its fixed lines after the first message, and says so to staff when the articles are in another language. Proof: test.
- [ ] 218. [code] Thank-you and stop detection in Spanish, French and German. From known issue 12. Proof: a test set per language.
- [~] 219. [code] "Ask the chat this question" on the Knowledge page: try a question against the articles and see what would be answered and why, without a visitor. Proof: test and manual walk.
- [~] 220. [docs] Guide: "Why did the AI say it did not know?" Proof: file.

## For teams that run it (221 to 230)

- [ ] 221. [code] A screen for whoever runs the server to list and create accounts, behind its own sign-in. From known issue 41. Proof: test that an account's own owner cannot reach it.
- [ ] 222. [code] Model and carrier keys per account. From known issue 41. Proof: test that one account's key is never used for another.
- [ ] 223. [code] A hold that keeps a conversation past its retention time, with who placed it and why. From known issue 42. Proof: fake-clock test.
- [ ] 224. [code] A second approver for chosen subjects before a reply can go. From known issue 42. Proof: test that one person's yes is not enough.
- [ ] 225. [code] Staff alerts by email to staff, each on a standing approval of its fixed words, and never to a customer. From known issue 19. Proof: test against the local catcher.
- [ ] 226. [code] Backups on a schedule, kept for a set number of days, each tried by a restore into a scratch database. From known issue 51. Proof: test with a fake clock.
- [ ] 227. [code] Attached files brought in by the importers. From known issue 47. Proof: test on the made-up exports.
- [ ] 228. [code] Undo for an import. From known issue 47. Proof: test that an import and its undo leave the database as it was.
- [ ] 229. [code] Change a ticket's status, assignment and tags through the public API, with every change in the audit trail. From known issue 44. Proof: tests generated from the description.
- [ ] 230. [test] Two real server processes on one Postgres server behind a local proxy, with the load test run against them. From known issue 17. Proof: numbers in `docs/perf/`.

## Needs the owner, a key or a host (231 to 240)

These are written down so they are not forgotten. A build session skips each until what it needs exists.

- [ ] 231. [owner] Run Docker once and record it (task 173).
- [ ] 232. [owner] Walk `MANUAL_TEST.md` on a second machine (task 191).
- [ ] 233. [owner] Name a maintainer and a security contact (task 196).
- [ ] 234. [key] The question set against a real model, with the wrong-answer count written down.
- [ ] 235. [key] The injection set and the translated-draft path against a real model.
- [ ] 236. [key] One real mailbox connected and one reply sent to an address the owner controls.
- [ ] 237. [key] One real text line, one text sent to a number the owner controls, one stop request honoured.
- [ ] 238. [host] The one-click deploy file deployed once, and what had to be fixed written down.
- [ ] 239. [owner] A Spanish speaker reads the Spanish labels.
- [ ] 240. [owner] An independent security review, starting from the list in `docs/security/review.md`.
