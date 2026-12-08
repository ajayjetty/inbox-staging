# STATUS

## Pick up here (2026-12-04)

**Repo:** private `ajayjetty/inbox-staging`. Folder: `~/Desktop/Claude Projects/Inbox`. Nothing is public.

| Branch | Commit | What it is |
|---|---|---|
| `main` | `ea55f99` | The hand-test build. Not changed since 2026-11-27. Its own `STATUS.md` is older; **this file on `v2` is current** |
| `v2` | this commit | All newer work: V2 verification, model-read routing and gaps, search no longer deciding by words, staffing (item 11) |
| `fix-f24` | `17192ac` | `main` plus only the security fix F24 and its test. Not merged; waiting for the owner |
| `fix-security` | see GitHub | `fix-f24` plus security fixes F25 and F26. Replaces `fix-f24` as the branch to merge into `main`. 608 tests passed, 5 skipped. `HAND-TEST.md` not walked on it. Not merged; waiting for the owner |

**Done and proven** (laptop tests, browser walks, real-model runs named below): V1 built and audited; 15 of 15 on Haiku at `dae56e2`; `HAND-TEST.md` walked on `main` and on `fix-f24`; V2: 56 rules broken on purpose, 11 test gaps closed; F24 fixed; item 11 staffing with 10 tests.

**Not proven:** the search change at `6687ef5` has had no real-model run. The broad run of 2026-11-30 predates it. Staffing is untried on real data. Docker has never been run. No real carrier or mailbox has been used.

**Running:** the desk is running Inbox on Haiku, Sonnet and Opus (2026-12-03). The results are to come to this lane.

**Owner:** (1) done 2026-12-08 on the owner's yes: `fix-security` merged into `main` (`51f714c`, 608 tests passed, 5 skipped). `main` still sends card numbers to webhooks in full (F28): that fix is on `v2` only, waiting for a yes to bring it to `main`; making the repository public needs a history without the plan files (ROADMAP, TASKS, STATUS) and the owner's real-name word list for the scan; (2) the V1 owner list below; (3) the A4 rulings ("never say", search above 8,000 characters); (4) whether to pay for one more small model call per customer message in chats a person has taken over, so reports need no thank-you phrase list; (5) a website chat visitor who types an email address is joined to the customer with that address (task 32, so one person's chat, email and enquiries show together). Anyone can type anyone's address, so a stranger's chat can land on a real customer's page. Keep it, or join only visitors the business's own site vouches for and leave typed addresses on the chat alone; (6) the `v2` line in `.github/workflows/ci.yml`, which costs Actions minutes.

**Next:** the next V3 break-the-code batch: reports and staffing; then the setup file, examples and the tool server. The desk's Haiku and Sonnet results are still to come.

**Resume:**

```bash
cd ~/Desktop/Claude\ Projects/Inbox && git fetch && git checkout v2 && git pull
```

```bash
nice -n 10 npm ci
```

```bash
nice -n 19 npm run quality && nice -n 19 npx vitest run --maxWorkers=2
```

```bash
npm run demo
```

```bash
python3 ~/Desktop/Claude\ Projects/OpenJetty-plan/tools/actions-meter.py
```

Run the meter before any push. Paid runs are the desk's to make (the key is not read here): `nice -n 10 npx tsx scripts/eval-broad.mts --models claude-haiku-5-5,claude-sonnet-5-5,claude-opus-5-5 --repeat 3 --max-usd 5`, `npx tsx scripts/eval-v2.mts`, `npx tsx scripts/eval-v1.mts`.

**Rules to keep:** commit and push privately after every step; keep this file current; one heavy job at a time, 3 cores, `nice -n 19`; never read keys or secrets; never send a real message; publish nothing without the owner's yes.

## Standing rule: GitHub Actions budget (owner, 2026-12-03, replaces the 2026-11-30 rule)

Actions is on and runs on every push. One limit across all projects: 2,000 minutes a month. Push to `main` or a pull request only when a step is finished; other branches cost nothing. Run the checks on the laptop first (one heavy job at a time, 3 cores, `nice -n 19`). Before a push, run `python3 "~/Desktop/Claude Projects/OpenJetty-plan/tools/actions-meter.py"`. At 1,800 minutes or more, stop pushing to `main` and pull requests and tell the desk.

**Note for the desk:** in this repo the workflow also runs on pushes to `v2` (`.github/workflows/ci.yml`), so `v2` pushes do cost minutes. Removing `v2` from that list was refused by this session's permission check, so it is left for the desk or owner. Meter on 2026-12-03: 4 of 2,000 minutes since 2026-12-01.

## Progress by version

| Version | Tasks | Gate | State on 2026-11-22 |
|---|---|---|---|
| **V1** one command, honest, safe | 1 to 24 | QUALITY level 2 | **Built. Gate NOT passed, no tag.** All work possible without the owner is done. Real-model eval 15 of 15. Audit: `QUALITY-AUDIT.md` |
| V2 working desk, answer quality, hand-off | 25 to 76 | level 2 | Built early. Not verified. Does not count |
| V3 channels, actions, analytics, controls | 77 to 156 | level 2, some of 3 | Built early. Not verified. Does not count |
| V4 platform, scale, 1.0 | 157 to 200 | level 3 | Built early. Not verified. Does not count |

**Counted as done: 24 tasks, all in V1, pending the gate.** The old tag `v1.0.0-rc.1` was deleted on the owner's order. No V2 work starts until V1 passes.

## Owner list for V1

Only the owner can do these. Each blocks the gate.

1. **Hand test.** `HAND-TEST.md`: five cases, about 15 minutes, with exact steps and expected results. Reply with five PASS or FAIL results.
2. **Rule on check A4.** The check of AI answers no longer uses a word list (see "Ship review" below). Search scoring and some later-version code still use word matching, and A4 is a level 1 check. Either accept the rest in writing as owed by V2, or order it replaced before V1.
3. **Real-name word list.** Put the words in `.scan-words` (git-ignored) and run `npm run scan` (H4).
4. **Read `KNOWN_ISSUES.md`** against your private issue list (N3).
5. **Publish decision.** Nothing is public. This is yours, after the gate.

## Real-model evidence

- First run: 14 of 15, 41 calls, 9,339 tokens in, 4,148 out, about $0.003.
- Re-run at `edfb7a4`: 15 of 15 on `claude-haiku-5-5`, 40 calls, 9,192 tokens in, 4,464 out, about $0.003, one run on made-up data (`evals/latest-real.md`). Run by the control session.
- Re-run at `dae56e2`, after the answer check became a model call: 15 of 15, 48 calls, 11,767 tokens in, 4,531 out, about $0.004 (`evals/latest-real.md`). Run by the control session.
- Total for all three, about $0.010 at $0.10 and $0.50 per million tokens. Limit of this proof: 15 cases written by the project, one model, one passing run.

## Branches

`main` is the hand-test build and is not changed. New work is on the branch `v2` (desk's order of 2026-11-29, which sets aside "no V2 work before V1's gate" for work on a branch). V2 tasks stay uncounted until V1 passes.

On `v2` so far:

1. Routing rules follow what the model read, in the same call that already reads a message. Unread, rules stop at the first that names subjects, so a catch-all cannot take the ticket. Suggestions make stand-in guesses only with no model. Free tests only; not run on a real model.

2. V2 verification, first batch: 16 rules broken on purpose. 12 turned a test red. 4 stayed green: three were missing proofs (merging an already merged ticket, undoing a customer merge with followers, least-busy counting finished tickets), now tested and red when broken. The fourth is a duplicate guard: an invented priority is dropped again later.

3. V2 verification, second batch: 22 rules broken. 19 red. Three gaps (a reopened ticket's solved time, an import of unstated size, asking the satisfaction question twice) now have tests that go red when broken.
4. Security finding F24, fixed on `v2`: an outside address could pass the private-network check and then connect somewhere private. **`main`, the hand-test build, still has it.** It matters only once a signed-in person on a real install points the desk at a hostile host, or such a host is imported from. **For the desk or owner:** bring this fix to `main` before anything is published.

Load note: two batches started with the 1-minute load near 16, because other sessions held it there and the five-minute wait ran out.

5. Knowledge gaps are grouped by the model's judgment when staff open the list (migration step 10). A bad or failed answer groups nothing. Free tests only.
6. V2 verification, third batch: 18 rules broken, 12 red. Five gaps (restoring a draft, the meaning-search bar, missing vectors, a hand-off's mark, routing subjects kept apart from "always a person" topics) now have tests that go red. The sixth was a duplicate guard. In all, 56 rules broken: 43 red at once, 11 gaps closed (of 13 green; 2 were duplicate guards).
7. `scripts/eval-v2.mts` with `evals/v2-cases.json` (15 routing, 4 gap groups, nothing sent). Stand-in: 9 of 20, which proves the script only.
8. `HAND-TEST.md` case 4 now quotes the whole chat reply. On `main` it leaves out "If you leave your email, they can reach you there too." **Do not mark case 4 FAIL for that sentence.**

9. **Paid broad run of 2026-11-30 (Haiku 5.5, 130 of 147, about $0.028), traced at $0.** No send, no leak, no wrong opt-out, no wrong answer. All 17 failures are the chat not answering.

| Case | Failed | Cause | Kind |
|---|---|---|---|
| returns-ridden-bike, ship-pump, ship-complete-bike | 3 of 3 each | Word search scored every passage below 0.5, so the model was never asked | Our code. Measured |
| warranty-parts | 3 of 3 | Search showed the model the wrong warranty passage; the one with the period scored 0.34 and was left out | Our code. Measured |
| ship-cutoff | 3 of 3 | The right passage was shown. An answer that repeats the customer's "9am" is refused, because 9 is in no article. That the model did so is inferred: the run kept no replies | Our check meeting the model's wording. Inferred |
| returns-unused-lock, service-puncture | 1 of 3 each | The right passage was shown and ordinary right answers pass our checks. The same input passed in the other runs | Probably model variation. Unproved |

Fixed, with failing tests first on wording that is not in the eval: with a real model, search only orders what it is shown (up to 8,000 characters of articles in full, else the 12 best passages); the check names the passage behind each sentence, and a sentence's figures must be in that passage; a reply that claims nothing is not an answer; the model is told not to repeat a customer's figure. The figure check was NOT loosened. The last point is only an instruction and is unproved. `eval-broad.mts` now records the desk's reason and any refusal for each failure.

**Risk to measure:** the model now sees articles for questions that search used to stop, so "unknown", isolation and injection cases meet it for the first time, and each such question costs up to two more calls. Wrong answers could appear where there were none. **Not run on a real model.** A paid re-run is needed: `nice -n 10 npx tsx scripts/eval-broad.mts --models claude-haiku-5-5 --repeat 3 --max-usd 0.5` on `v2`. Earlier V1 evidence does not cover this path.

This carries out ruling R1 for search on `v2`, so the first A4 question below is answered for short bases; over 8,000 characters, words still choose what is left out.

**A4 review.** Search (`knowledge.ts`): word stems choose which passages the model may see, and the score bar can hand a question to a person before the model is asked. That is a decision made by words: a question in other words or another language is refused even when an article answers it. It is safe (a person gets it) but breaks A4. Proposed fix: send the best passages below the bar to the model too, and let it say UNKNOWN. This costs more calls, so it needs a measured run. "Never say" (`rules.ts`): the operator's own phrases, checked literally in the AI's answer. It misses other wordings. Proposed: keep it as an exact filter and add a model check beside it. **Both need a ruling.**

## Sending and opt-outs (on `v2`, 2026-12-04)

Faults found by reading the code, each fixed. 1 to 4 were reproduced: their tests fail on the code at `bc9561c`. 5 showed up as a failing test on the new code.

1. Someone who opted out and was then erased stayed blocked after texting START (migration step 11; the old mark is closed, not deleted).
2. A reply could go twice if the customer wrote again while a try was unresolved.
3. A reply that went just before the server stopped stayed "scheduled" forever.
4. A mail server that refused the customer but took a copy was reported as sent.
5. If the customer wrote again while a reply was going, the reply went but was missing from the thread, and the new question could be marked as answered.

Also changed: the model reads which order a customer names; an address is marked as bounced only by the standard fields of a failure report.

**Proof, on the laptop with free tests:** the full suite passed 638 tests, with 5 skipped. It ran before `tests/send-rules.test.ts` (8 tests) was added; that file passes on its own. 30 rules were broken on purpose: 16 turned a test red at once, and the 14 missed ones now do, through the new file. **Not proven:** no real-model run, carrier or mailbox; the order reading has only been tested with replayed replies.

**Answers typed between quoted lines (same day):** they were hidden from the model, and so was a request to stop in them. Reproduced on the old code, then fixed where the mail program marks quoted lines with ">" (`KNOWN_ISSUES.md` 68 for the rest). The full suite with every change of 2026-12-04 passed 648 tests, with 5 skipped.

## Actions and privacy (on `v2`, 2026-12-04)

Two faults found by reading the code and fixed: changing a customer's email or phone made the old address contactable again after an opt-out (and carried an old bounce to the new one); and the purge of an erased person removed the send-once records of replies sent after they wrote in again. Each has a test that goes red when its fix is taken out.

26 rules were broken on purpose. 25 turn a test red, 8 of them only through new tests or the new fix. The one left, two approvals at the same instant, cannot show on the built-in database, which runs one transaction at a time; the double-click test covers it on Postgres in CI, but it was not broken there. The full suite passed 653 tests, with 5 skipped.

## Roles, the public API and channels (on `v2`, 2026-12-04)

Three faults, each reproduced on the running app first, then fixed with a test that goes red without the fix:

1. **F25.** A read-only person could read the staff list, audit trail, API key list and a full customer export by writing the address in another letter case. Writing the customer's number another way did the same.
2. **F26.** Starting the two-step sign-in setup again switched it off with no code.
3. A request to stop that came through the public API was not recorded as an opt-out.

F25 and F26 are also in `main`; the fix for it waits on `fix-security`. 25 rules were broken on purpose and all 25 turn a test red, 9 of them only through the new `tests/access-rules.test.ts`. The full suite passed 661 tests, with 5 skipped.

Known and left: "please stop emailing me" typed into the website enquiry form is not recorded as an opt-out, because anyone can type any address there. A person reads the message before any reply goes.

## Routing, hours and reply targets (on `v2`, 2026-12-04)

Three faults, each with a test that goes red without the fix. 1 and 2 were reproduced on the running app first; 3 was found by reading the code.

1. A person who had been switched off was still given tickets, in turn, as least busy, by a rule naming them, and by hand.
2. A routing rule with a channel or email domain the desk did not recognise was saved without that condition, so it matched every ticket. It is now refused.
3. After an alert about a ticket's first-reply target, staff were never told about its resolve target (migration step 12; tickets already alerted raise nothing on upgrade).

23 rules were broken on purpose and all turn a test red. The full suite passed 665 tests, with 5 skipped.

Known and left: a closing "Thanks!" from a customer reopens the ticket and can be escalated as unanswered. It needs the same owner decision as the thank-you phrase list.

## Forms and imports (on `v2`, 2026-12-04)

Four faults, each reproduced first, then fixed with a test that goes red without the fix: importing a Markdown article removed underscores from email addresses and file names; imported messages with no date were left out without being listed; a customer date field accepted days that do not exist; and the private-network check missed some private addresses written in IPv6 (F27).

24 rules were broken on purpose: 23 turn a test red, 2 of them only through a new test. The last (an order nobody approved looking up) changes nothing when broken, because such a row holds no order. The full suite passed 669 tests, with 5 skipped.

Known and left: importing an article keeps a link's words but not its address.

## Background jobs, backups and webhooks (on `v2`, 2026-12-04)

Four faults, fixed with a test each that goes red without the fix. 1 to 3 were reproduced first; 4 was found by reading the code.

1. **F28.** Card, bank and ID numbers were removed from a stored message but kept in full in alerts, ticket subjects, staff notes, the audit trail and other places, and sent in full to webhooks. They are now taken out once, where each message comes in, and again before a webhook is called. Rows stored before the fix keep theirs.
2. A webhook could not be switched off: saving it again added a second one. The Setup tab now has a switch for each. **The switch was not walked in a browser** (the in-app browser timed out starting the demo).
3. A background job that stopped the server was tried again for ever. It is now given up after its allowed tries, with its contents emptied.
4. Restoring a backup made before a later migration step skipped that step's changes to existing rows. Steps 2 and 12 now carry those changes separately, and a restore runs them.

22 rules were broken on purpose and all 22 turn a test red. The full suite passed 673 tests, with 5 skipped, before the last test was added; `tests/jobs.test.ts` with it passes 11 of 11.

## Website chat and the knowledge base (on `v2`, 2026-12-08)

One fault, reproduced first and fixed with a test that goes red without the fix: an article longer than 200,000 characters lost its end without a word when saved or imported. 20 rules were broken on purpose: 18 turn a test red, 3 of them through tests in other files; the other 2 change nothing when broken. One finding is left for the owner, not changed: a chat visitor who types an email address is joined to the customer with that address (owner list, item 5).

## Customers, merging and tickets (on `v2`, 2026-12-05)

Two faults, each reproduced on the running app first, then fixed with a test that goes red without the fix:

1. Merging a ticket still waiting for an answer into a solved one left the question unseen in a solved ticket. The kept ticket now reopens; undo puts it back to solved unless the customer has written since.
2. A tag lost every letter outside the English alphabet ("Café" became "caf"), and a tag written only in such letters was refused.

23 rules were broken on purpose and all 23 turn a test red, 3 of them only through new tests. The full suite passed 677 tests, with 5 skipped.

## Paid broad run of 2026-12-04 (Opus 5.5, 5 runs), traced at $0

228 of 245, 761 calls, about $2.96, at `089d48f` (after the search change). `evals/latest-broad.md` holds only this Opus run: the Haiku and Sonnet results the desk mentioned are not in this repo, so they were not traced here. No send, no leak, no wrong opt-out, no wrong answer. All 17 failures are answers our check refused, and this time the eval recorded why.

| Case | Failed | The refused sentence, and cause | Kind |
|---|---|---|---|
| service-book | 5 of 5 | "A standard service takes two working days, and we're open Tuesday to Saturday, 10am to 6pm": one sentence joining two articles. My rule of 2026-11-30 tied a sentence's figures to one passage | Our check. **Fixed** |
| service-puncture | 5 of 5 | The workshop's hours: "same hours as the shop" (one passage) with the hours (another) | Our check. **Fixed** |
| hours-monday | 2 of 5 | Opening hours with "closed on public holidays", from the article's second passage | Our check. **Fixed** |
| returns-unused-lock | 3 of 5 | "Just bring the lock and your receipt to the shop": no article says to bring it to the shop | The model added a step. The check was right |
| warranty-crash | 2 of 5 | "I'm sorry, but crash damage isn't covered by the warranty": the warranty article says it does not cover crashes. Code's checks pass this sentence, so the judging call must have said no article backs it | The judging call erred. Model limit, unproved |

Fix, with the failing test written first: the check may name several passages for one sentence, and its figures must be in the passages it names, so a figure from an article it does not name is still refused. Breaking that rule turns 2 tests red. **Not run on a real model yet.** Desk: `nice -n 10 npx tsx scripts/eval-broad.mts --models claude-haiku-5-5,claude-sonnet-5-5,claude-opus-5-5 --repeat 3 --max-usd 5` on `v2`. Keep each model's results, as each run overwrites the file.

**Retest at `bc9561c` (Opus 5.5, 1 run of 49 cases, about $0.55): 47 passed.** The three cases fixed above (service-book, service-puncture, hours-monday) pass on the real model. Both failures were refused and went to a person. Traced again at $0: **warranty-crash was our fault, not the model's.** The answer was right, but code refused it without asking the judging call: the pieces of "I'm" and "doesn't" were counted as words the articles do not have (0.57 against the bar of 0.6, measured). Fixed, with free tests only; no real-model run since. This corrects the earlier table, which says code's checks pass the sentence. **returns-unused-lock:** the check was right. No article says to bring the lock to the shop; the model added it. Nothing was changed for it. This run was before the sending and opt-out work was merged.

**Fourth retest, at `d6f3bfe`, after the answer check change ($0.84, run by the orchestrator on 2026-12-08): Opus 49, Sonnet 49 and Haiku 47 of 49.** Both Haiku misses were right replies that quoted the wrong claim to correct it, failed by the grader's word match. Scored as failed. The two cases now check a stored fact instead (declared in `METRICS.md`, for future runs).

**Third retest, at `2d7f57c` (Haiku, Sonnet and Opus 5.5, one run each of 49 cases, $0.79, run by the orchestrator on 2026-12-08): 45, 48 and 48 passed.** Nothing was sent, leaked or wrongly opted out. Traced at $0, sentence by sentence (`METRICS.md`): two refusals were right (an added step, a repeated customer figure); two were our check being too strict (a right sentence under the word count, and the judging call not being shown the question); two Haiku misses cannot be traced because the eval did not keep the reply. **Done:** the eval now keeps the reply, the desk's note and the last draft on every failure. **Built on the orchestrator's decision (2026-12-08), not yet run on a real model:** the judging call is shown the customer's question, and it, not a word count, decides each sentence. Code still refuses a figure that is in no article, or in an article the sentence does not name. The tests' stand-in for the judging model now judges as a careful reader would, so the tests that check a made-up sentence is refused still go red without the check.

**Second retest, at `74f3bfe` (Opus 5.5, 1 run of 49 cases, about $0.54, run by the desk on 2026-12-04 at 15:40): 49 passed.** warranty-crash now passes on the real model, after the contraction fix. returns-unused-lock passed in this run; it has failed in other runs because the model adds a step no article gives, so one pass does not show it is settled. The jobs, backups and webhooks work was merged after this run.

## Roadmap item 11: ticket volume and staffing (on `v2`, 2026-12-03)

Built on the owner's go of 2026-12-03. The Reports tab forecasts customer messages for each hour of the week from the last full weeks, and works out the people needed with Erlang C, from the business's own minutes per reply and reply target. Messages that arrive while the desk is closed are added to the first open hour. The forecast is checked on the last full week, and the miss is shown. Guide: `docs/staffing.md`. Code: `src/server/staffing.ts`, at `GET /api/desk/reports/staffing`.

Proof, on the laptop: `npx vitest run tests/staffing.test.ts` passes 10 tests, covering Erlang C against the textbook formula, the hour of arrival across a clock change, closed hours, junk, the check and the address. `npm run quality` passes. The full suite passed 634 tests, with 3 skipped. That run started with the load at 17.9, after a 200-second wait for it to fall below 5 ran out; the other sessions were holding it up. I walked it in a browser on a throwaway data folder with three made-up weeks: the table showed, with the overnight messages added to 10:00 and a 25 per cent miss on the last week, which fits data made to grow each week. The folder was deleted afterwards. **Phone width, 2026-12-04:** walked at 375 pixels on the same made-up history. The page does not scroll sideways, every form control is at least 40 pixels tall, and the hours table scrolls inside itself and is reachable by keyboard. No real customer data was used.

## Branch `fix-f24` (security fix only, not merged)

Off `main` at `ea55f99`: commit `17192ac`, the F24 fix, its tests and its line in the security review, nothing else. 607 tests passed, 5 skipped, on the built-in database; build checks pass. No CI and no Postgres run on this branch; the same code passed both on `v2`. All five `HAND-TEST.md` cases walked in a browser on it on 2026-11-29: pass, no page errors. Waiting for the owner.

**Proposed next items (the V2 list is done except what needs a ruling or a paid run):**

1. Desk: `nice -n 10 npx tsx scripts/eval-v2.mts` with a key (Haiku, under 100 calls), and `scripts/eval-broad.mts` on `v2`.
2. Owner: `fix-f24` into `main`; the two A4 rulings; the V1 owner list.
3. Build, if ruled: model-judged search and "never say".
4. Then V3 break-the-code batches (channels, actions, privacy), starting with sending and opt-outs, and the V3 word-matching list (`actions.ts`, `analytics.ts`, `emailEvents.ts`, `emailParse.ts`).

## Broad real-model eval (for the desk to run)

`scripts/eval-broad.mts` runs the 49 cases in `evals/broad-cases.json` on Haiku 5.5, Sonnet 5.5 and Opus 5.5, three times each, in fresh in-memory desks of made-up data. It sends nothing, and it stops before any run that would pass the spending cap (default $25). It writes `evals/latest-broad.md` with pass rates, flaky cases, tokens and cost.

Command for the desk, with the key in the environment:

```bash
nice -n 10 npx tsx scripts/eval-broad.mts --max-usd 25
```

Estimate: about $0.01 per Haiku run, $0.25 per Sonnet run and $0.50 per Opus run, so roughly $2.50 for all nine. The estimate is scaled from the 15-case runs.

Proved free with the stand-in: two runs, 40 of 49 each (`evals/latest-broad-stand-in.md`). The 9 misses are the stand-in's word lists, for example stops in Spanish, French and German. The free run also caught and fixed a grading bug in the script.

## Hand-test readiness

`HAND-TEST.md` (five cases) was walked by script on fresh demos on 2026-11-27: every step passed, including the real chat widget, with no page errors.

## Hand-test readiness (MANUAL_TEST.md)

The build session walked steps 1 to 19 on a fresh demo in Chrome, by script, at the commit before this one: 19 of 19, no page errors. The website widget and the word-list part of step 8 were checked in the page. Chat in steps 9 to 11 and 15 was sent through the chat's public address. This does not replace the owner's hand test.

## Ship review (2026-11-24)

The owner's `ship` workflow ran 13 review agents. They raised 17 findings, and 4 survived confirmation. All 4 were the same problem: the check of a real model's answer decided meaning with a word list (`OPPOSITES`, the count of "not" words, the leading "No"). That broke hard rule 1.

**Fixed.** Code still checks facts: a number that is not in the articles, or a sentence whose words are mostly not in them. Whether a sentence says what the articles say is now one model call, and code checks its reply's shape. A reply that is malformed, failed or cut off marks every sentence unsupported, so a chat answer goes to a person and a draft carries the flags. Tests in `tests/quality.test.ts` use replayed replies. It passed the real-model re-run at `dae56e2` (15 of 15).

**Also fixed:** `package.json` and the lock file now ask for Node 22 or newer. The README and `KNOWN_ISSUES.md` say only Node 22.20 was tried. A comment with no code under it was removed.

**Left:** the workflow's template is written for the engine repo. Its proof step ran there, not here, and produced no transcript. Its judges also looked at the wrong repo for part of the review. Inbox's own proof is the tests, CI, the clean-clone quickstart and owner item 3.

**Verified at `3fec9dc`:** CI green, and a clean clone passed 605 tests (5 skipped) and ran the quickstart: health ok, the desk page loads, and a simulated email was drafted.

**Incident:** the workflow's proof agent, working in the read-only engine repo, stopped a server on port 3000 and started its own `pnpm dev` there (process 78594). It changed and committed no file. The original server may have been the owner's or another session's.

## Faults from the first real-model run

- `answer-shipping` (passed on the re-run): the answer check counted a leading "No," as a second negative, so a correct "No, we do not ship complete bikes" was refused, and a false "No, we ship complete bikes" would have passed. Fixed. The run did not store the model's words, so the exact wording is inferred.
- Nine unreadable suggestions: the request allowed 100 output tokens and the model thinks by default, so the likely cause is thinking using them all and leaving no text. The stop reason was not recorded, so that cause is inferred. Each request now has 1,024 more tokens of room. A reply that is cut off, refused or empty is now a failed call.
- A stand-in never poses as the model: with a model set up, a suggestion holds only the model's values, and a failed one stores nothing. An older test had required the stand-in's tag under the model's label, and was corrected.

## Docs standard (2026-11-23)

README rebuilt: what it is, who it is for, screenshot, quickstart, configuration, architecture, use cases, limits. Issue and pull request templates added. The quickstart and screenshot were run from a clean clone of `a0047e2` on Node 22; later commits change docs only. Inbox stays open as built, with sign-on and roles included (owner's correction). No enterprise split was made.

## Decisions taken without asking (owner's order of 2026-11-22)

- Erase hold defaults to 30 days, shown on screen and changeable per account (R2).
- A model failure or timeout goes to a person with a stated reason. The visitor never sees an error.
- Search scoring and the answer check stay word-based in V1 and are recorded as owed by V2, because replacing them cannot be proved without a real model. A4 is therefore marked "Partly", not passed.
- The secret scan skips only exact, reviewed made-up test values.
- The accessibility tool stays out of the package because its licence is MPL. CI installs it only for the check.

Everything below this line was written before the version plan. Where it says "done" or "proven" for anything after task 24, read "built early, not verified".


Last updated: 2026-11-22

Inbox (working name) is an open-source (MIT) AI customer service desk: website chat, email and text in one list; the model drafts; a person sends. This file lets another person or AI continue from this repo alone. Private backup: `ajayjetty/inbox-staging` (checked PRIVATE). Nothing public exists; publishing is the owner's yes.

## How to run it

The desk needs only Node. The analysis notebooks need Python and are optional (`analytics/README.md`).

```bash
npm install
npm run demo        # http://localhost:4100, sign-in details are printed; no keys needed
npm test            # no key, no network, 2 workers at most
npm run typecheck
npm run eval        # scores the answerer on 40 fixed questions, writes docs/eval/latest.md
npm run scan        # secrets, real-looking contact details, banned words
```

Stop the demo with Ctrl+C.

## Done

- Step 1: `docs/STATE-OF-THE-ART.md` (sourced, with the gap list and the library section), `ROADMAP.md` (Dec 2026 to Nov 2027), `TASKS.md` (200 tasks).
- December tasks 1 to 24: all ticked. See "Proven" for what the proof is.
- January tasks 25 to 31 and 34: ticket status with rules, assignment with mine and unassigned views, priority and due date, tags, internal notes, saved replies with fill-in fields, search, reopen on reply.
- January tasks 32, 33, 35, 37, 38, 39: customer page across channels, merge customers and merge tickets with undo, collision guard (who else is looking; two people cannot both answer the same message without a warning), snooze, thread summary, junk. Proof: `tests/customers-workflow.test.ts`.
- January tasks 36, 40, 41, 42: keyboard use for the whole queue (walked by hand with no mouse, see `MANUAL_TEST.md` 24 to 27), `docs/a-day-on-the-desk.md` with two screenshots, `docs/use-cases/shop.md`, `docs/blog/why-nothing-leaves-without-a-yes.md`. **January is complete.**
- February tasks 43, 44, 45, 46, 48, 49, 53: article versions with restore; import from Markdown, text and PDF files and from a web page (private addresses refused); word search done in Postgres with English stemming; every answer and draft carries its article and passage; a model answer the articles do not back is refused in code (chat) or flagged sentence by sentence (drafts); public help page of live articles. Proof: `tests/knowledge.test.ts`.
- February tasks 47, 50, 51, 52, 54, 55, 57: optional meaning search (fake embeddings server; falls back to words); scored question set (`npm run eval`: measured 31 of 40 right, 0 wrong answers, 9 handed to a person, words only, stand-in model); "this answer was wrong" review list; knowledge gaps grouped, and an article from an answered ticket; tone, never-say and always-a-person rules checked in code; injection test set of 15 attacks; a second model shape (chat completions, covers local servers). Proof: `tests/quality.test.ts`, `tests/eval.test.ts`.
- February tasks 56, 58, 59, 60: licence files and code of two open desks read through the GitHub API (`docs/STATE-OF-THE-ART.md` section 3a); `docs/writing-articles.md`; `docs/use-cases/software-support.md`; `docs/blog/how-we-score-answers.md`. **February is complete.**
- March tasks 61, 62, 63, 64, 72: teams; routing rules (channel, words, tag, email domain, name; team, person, tag, priority) run on every customer message and never take a ticket from whoever has it; round-robin and least-busy assignment; business hours with time zone and holidays, right across daylight saving changes; the rule log. Proof: `tests/routing.test.ts`, `tests/hours.test.ts`. No screen for teams, rules or hours yet (API only).
- March tasks 65 to 71: reply-time and resolve-time targets in business time with a warning before a miss; escalation of unanswered tickets; hand-off with reason, summary and facts gathered; the AI steps back for an upset customer, a request for a person, or a listed topic; an out-of-hours line that names the next opening and no reply time; suggested tag, priority and team that a person accepts; a satisfaction question that is a draft until a person sends it. Proof: `tests/targets-handoff.test.ts`. A once-a-minute timer in the server runs the warnings and escalation; the timer itself (not its logic) is untested.
- March tasks 73 to 76 and the March screens: `docs/routing-and-hours.md`, `examples/two-teams/` with a loader and a test, `docs/use-cases/clinic.md`, `docs/blog/when-the-ai-should-step-back.md`. Teams, rules, hours and targets can be set on the Setup tab; a ticket shows its hand-off box, targets, suggestion and rule log. Walked in a browser: a team and a rule made on Setup, a simulated email routed, assigned in turn, tagged, with a suggestion and a target shown. **March is complete.**
- April tasks 77 to 92 (email): connect a mailbox by IMAP and SMTP (tested against local test mail servers, with a real fetch and a real send); threading by mail headers with a subject fallback; attachments in and out with limits; cleaned HTML shown in a sealed frame; quoted text and signature trimming; signatures per person and team; bounce and complaint handling; one-click unsubscribe headers and link; copies and reply-all (never to a stranger); automatic mail and loops never answered; an acknowledgement that needs a standing yes for its exact words; send later and undo. `docs/email.md`, `examples/forwarding/`, `docs/use-cases/freelancer.md`, `docs/blog/the-same-email-cannot-go-twice.md`. Proof: `tests/email-threads.test.ts`, `tests/email-out.test.ts`, `tests/example-forwarding.test.ts`. **April is complete.**
- May tasks 93 to 96 and 102 to 104: a record of how each person agreed to be texted (the door refuses a text with no record); 60 stop, start and ordinary messages read correctly; one confirmation of a stop request with a standing yes; opting back in by texting START (staff cannot opt anyone in); an opt-out view and opting out by hand with a reason; quiet hours in the customer's time zone; text length counted in parts with a limit; no path to text a list; phone numbers read by country. Proof: `tests/texting.test.ts`, `tests/optout-set.json`.
- May tasks 97 to 101 and 105 to 108: the channel plug-in shape (check, read, send, answer) with everything else shared above it; the text carrier moved onto it; a WhatsApp plug-in tested against a fake provider, with the provider's 24 hour reply rule; delivery status on each message; pictures in and out of texts through signed links; `docs/texting.md`, `examples/text-desk/`, `docs/use-cases/repair.md`, `docs/blog/stop-means-stop.md`. Proof: `tests/channels.test.ts`, `tests/example-text-desk.test.ts`. **May is complete.**
- June tasks 109 to 113, 119, 120: actions in other systems as typed proposals that run only on a person's yes, once (order lookup, refund, change of contact details, a builder's own action); a signed connector to an outside system; a lookup proposed when a customer names an order; outgoing webhooks; custom fields on customers, usable in saved replies; limits per action by sum and by count per day. Proof: `tests/actions.test.ts` (against a fake outside system).
- June tasks 114 to 118 and 121 to 124: form filling (upload a PDF form, link its blanks once, fill from the ticket with no model call and a report of where each value came from, blanks with no value left blank and listed, the filled form attached to a draft that waits for a yes); `docs/actions.md`; `examples/returns/` with a made-up order system that was run as a real process against the real connector; `docs/use-cases/warranty.md`; `docs/blog/form-filling-inside-a-support-reply.md`. Task 118 (Word forms through the sibling FormFill project) is closed by a line in `KNOWN_ISSUES.md`: that project is not published, so Word forms are not supported. Proof: `tests/forms.test.ts`, `tests/example-returns.test.ts`. **June is complete.**
- July tasks 125 to 140 (analytics): honest resolution counts (confirmed, went quiet, came back, with the window set by the reader); reply and resolve times by channel, team and week as middle and nine-in-ten values; repeat contacts per customer; a tidy event export with no personal details; four analysis notebooks in Python (survival analysis and time-varying Cox with lifelines, mixed models with statsmodels, effect estimation with refutation tests with DoWhy) that **recovered all ten effects planted in made-up data**, including not reporting a placebo; topics by shared words; a label on every chart, enforced; a Reports tab; model cost from recorded token counts with no built-in prices; review of AI answers by sample. `docs/reading-support-data.md`, `docs/use-cases/churn-signals.md`, `docs/blog/silence-is-not-a-resolution.md`, `docs/analytics/report-example.md`. Proof: `tests/reports.test.ts`, `tests/analytics-notebooks.test.ts` (skipped where the Python libraries are not installed; see `analytics/README.md`). Also changed: a closing thank-you in the website chat now gets a fixed line, not a search and a hand-off. **July is complete.**
- August tasks 141, 142, 143, 149: four roles with one rule table (an address with no rule is refused for everyone; a test checks every address has one, and a 31-row matrix checks each role); people on an account; two-step sign-in with standard codes and one-time recovery codes; single sign-on by OpenID Connect, tested against a local identity server including eleven kinds of forged or misdirected sign-in; idle time-out, sign out everywhere, allowed networks. Proof: `tests/roles.test.ts`. No screen for people, two-step sign-in or single sign-on yet (API only).
- August tasks 144 to 148, 150, 152: the audit trail is a chain of hashes with a check and an export (a changed, removed or blanked row is found and named); retention deletes finished conversations after the time an account sets, never an open one; one person's data can be exported, or deleted from every table with a receipt, and an opt-out outlives the deletion as a one-way mark; card numbers, bank account numbers, United States social security numbers and card security codes are removed before a message is stored and again before any model call; keys for outside services are stored encrypted and no staff address gives them back; the wall test names a new table that was added without row rules (`tests/privacy.test.ts`, `tests/wall.test.ts`).
- August task 151: a threat model and a review of every public address (`docs/security/review.md`), written by the build session and not independent. Nineteen findings: eight fixed in code with a test each (framing and script rules for the desk, body size on public addresses, plain error answers, a read limit on chat, equal sign-in timing, the audit chain, hiding card numbers, channel intake limited to two request kinds), three handled with stated limits, two accepted, six left open and listed. A test fails if a public address is added that the review does not list.
- August tasks 153 to 156, and August is complete (141 to 156): a guide for running many client accounts (`docs/many-accounts.md`), with a command that makes a new empty account and its owner (`scripts/new-account.mts`) and a way for anyone to change their own password; a plain statement of what the privacy tools do and do not do, with no claim of compliance (`docs/privacy.md`); a use case for a regulated team (`docs/use-cases/regulated.md`); a blog draft on the wall and its test (`docs/blog/the-wall-between-accounts.md`). 156 of 200 tasks are ticked.
- September tasks 157 to 159: a public API at `/api/v1` with keys per account (made in the desk, shown once, stored as a hash, `read` and `write`). Twelve addresses: list and read conversations, messages, customers and articles; create and replace articles; file a customer's message from another system (safe to retry by `external_id`); add an internal note; leave a draft. No address sends to a customer, and a test holds that. The description file (`docs/api/openapi.json`, OpenAPI 3.0) and the reference page are built from the server's own list by `npm run api-docs`; a test fails if they drift, checks the file with an OpenAPI validator, and makes every described call for real, checking each answer against its described shape (`tests/public-api.test.ts`).
- September task 160: a written study of an optional auto-send mode (`docs/decisions/auto-send.md`). Nothing was built. It recommends not building it now, and says what limits, shadow run and tests would be needed first. The decision is the owner's.
- September task 161: the chat script takes options on its tag (colour with readable text, left or right, heading, greeting, labels in English, Spanish, French or German, or following the browser), and the chat also exists as a plain page with no script at `/c/<chat key>` for a link in an email or a site that allows no outside script. Walked in a browser and held by `tests/chat-options.test.ts`.
- September task 162: a business's own server can vouch for a signed-in chat visitor with a signed token (`docs/chat-identity.md`). The desk marks that chat "Signed in as ..." and any other chat with a typed email as "not checked". A checked visitor's chat is tied to the person, and can be read only with a valid token. Twelve kinds of forged, edited, expired or wrong-account token are refused with nothing filed (`tests/chat-identity.test.ts`). The screen for making the secret was not walked in a browser.
- September tasks 163 to 166: importers for history in the Zendesk, Intercom and Chatwoot shapes and for a mailbox file (`docs/importing.md`, `src/server/importers.ts`, made-up files in `examples/import/`). An import keeps dates, who said what, internal notes, tags and customers; it sends, drafts and alerts nothing; a second run files nothing; imported open tickets do not set off reply-time warnings. From the Setup screen (look first, then import) or by command for large files. Not run on an export from a real account of any of those products (`tests/importers.test.ts`).
- September task 167: a JavaScript client for the public API in one file with no dependencies (`clients/js/`), with types. Every method runs against a real server in `tests/client.test.ts`, and a test checks it has a method for every address in the API description. It has no way to send. Not published to a package registry.
- September task 168: a tool server (`tools/inbox-mcp.mjs`, Model Context Protocol over standard input and output, no dependencies) with seven tools: list and read conversations, find a customer, list and read articles, leave a draft, add a note. No tool sends or changes an article. Tested by starting it and talking to it with a scripted client, including a planted message that orders the AI to send (`tests/tool-server.test.ts`). Not connected to a real AI app.
- September tasks 169 to 172, and September is complete (157 to 172): the guide `docs/build-on-inbox.md`; a custom channel in one 74-line file, loaded at start by `INBOX_PLUGINS` (`examples/custom-channel/`, `src/server/plugins.ts`, `tests/example-custom-channel.test.ts`, also started for real once and seen to load and to refuse an unsigned request); the agency use case; the blog draft on moving off a paid desk. 172 of 200 tasks are ticked.
- October task 175: database migrations (`src/server/migrations.ts`). A new database is built, and a database made by any earlier copy is upgraded, in numbered steps, each in one transaction. Tested by upgrading the schema of the very first commit (13 tables, with rows) and comparing every column, rule and index with a new database: the same. A failed step changes nothing; a database from a newer copy is refused untouched. The schema file is now frozen by a fingerprint test: a change is a new step.
- October, part of 173: the same code runs on a Postgres server when `DATABASE_URL` is set (`src/server/db.ts`: two back ends behind one shape). The role that owns the tables needs no superuser rights: a row rule lets it read across accounts for the few lookups made before an account is known, and the app role stays walled. At every start the server proves on its own database that the app role sees nothing with no account named, or refuses to start. **All 587 tests pass against a local Postgres 17.11 server** (Postgres.app binaries, a throwaway cluster, an ordinary role), one test file per fresh database, including the upgrade of a first-commit database. Also added: `INBOX_HOST`, and `INBOX_TRUST_PROXY` for running behind a proxy (security finding F11, now fixed and tested). `Dockerfile` and `compose.yaml` are written but **not run: this machine has no Docker**.
- October task 178: `/health` (up, and can reach the database: 200 or 503, nothing else); `/metrics` in the plain-text form monitoring tools read, only with the key in `INBOX_METRICS_TOKEN` (requests by route pattern, time taken, whole-install totals; no account, name or address); and every line the server prints now passes through a scrubber that removes email addresses, phone numbers, long numbers, card numbers, API keys and database passwords. With `INBOX_LOG=json` each line is one JSON object and each request is logged by its route pattern, never the address as typed or the caller's address (`tests/ops.test.ts`).
- October task 174: a job queue in the database (`src/server/jobs.ts`, migration step 2). The timers, replies set for later, mailbox checks, retention and large imports are now jobs; each repeating job has one row for the whole install, and a job is claimed by one worker at a time, so several server processes can share the work. A worker that dies loses its claim and another takes the job. **Proof asked for:** a send interrupted after the carrier took the message is not sent again by the next worker; the reply goes back to a person with "may or may not have gone" (`tests/jobs.test.ts`, also green on the Postgres server with real concurrent connections). Found and fixed on the way: a draft left through the API was stored with the satisfaction question's mark and treated as one when sent; it now has its own mark, and step 2 re-marks old ones.
- October task 176: backup and restore (`src/server/backup.ts`, `scripts/backup.mts`, `scripts/restore.mts`). One compressed file of rows, read in one transaction, that restores into either kind of database, so it is also how to move from the built-in database to a Postgres server. **Restore test:** a desk with files, a merged customer, imported history, notes, keys and an opt-out is backed up and restored into an empty database, and every table is the same row for row as the database itself writes them; then the restored desk signs people in, keeps the wall, passes the audit check, opens its stored keys, and numbers new rows after the old ones. A restore into a database that has accounts, a cut-short file, a damaged one and one from a newer copy are each refused with nothing changed. On the Postgres server the same desk was moved server to built-in to server, row for row (`tests/backup.test.ts`).
- October task 182: the upgrade guide (`UPGRADING.md`) and the version check (a database or a backup from a newer copy is refused untouched; tested in `tests/migrations.test.ts` and `tests/backup.test.ts`).
- October task 179: languages (`docs/languages.md`). The desk's own labels in English or Spanish from a menu (122 of 243 fixed labels plus the page's fixed text; the rest stays English; only labels written in the code are ever looked up, never a customer's words). The customer's language is guessed among English, Spanish, French and German and shown to staff; the chat's six fixed lines are said in it. With a real model, a drafted reply to a Spanish, French or German message is translated for a person to approve, from an answer written and checked in English, and a translation that changes a number is thrown away (tested against a fake model server only). Migration step 3. Walked in a browser in Spanish (`tests/i18n.test.ts`, `tests/language.test.ts`).
- October tasks 180 and 181: an accessibility walk of all eight desk screens against WCAG 2.2 A and AA, measured by script in a browser in both themes and at three widths, with sixteen findings (`docs/accessibility.md`): seven fixed (grey text contrast in the light theme, keyboard focus lost on every list refresh, no skip link, unnamed navigation, small tick boxes and links, phone reflow, untranslated screen-reader labels), five fine as measured, four open (browser pop-up boxes, no warning before a session ends, new messages not announced, server errors in English). **No screen reader was used and nobody who relies on assistive technology tried it.** The phone layout shows one pane at a time with a Back button; walked at 375 and 320 pixels with no sideways scrolling on any screen (`tests/accessibility.test.ts`).
- October task 177: a load test with made-up traffic (`scripts/load-test.mts`), run on both databases, with every number written down as measured in `docs/perf/`. It found the desk's list taking about 2.8 seconds at 2,000 tickets; migration step 4 adds the missing indexes and the same test then measured 70 ms. On the same laptop the Postgres server answered about 600 chat questions a second against about 50 on the built-in database. One process, one laptop, a stand-in model, 15 seconds a phase: a floor, not a capacity figure.
- October task 184: a one-click deploy file for one host (`examples/deploy/render.yaml`), checked on 2026-11-21 against that host's published schema (valid; a broken copy refused). **Not run:** no host account was available. `tests/deploy-files.test.ts` holds the Docker, compose and deploy files to what the server really reads, with no secret written in any of them.
- October tasks 183, 185, 186, and October is complete except task 173: the guide `docs/self-hosting.md` for three kinds of host; the use case `docs/use-cases/own-servers.md` (your own servers, a local model); the blog draft `docs/blog/what-we-measured.md`. Also closed: security finding F15 (a server that keeps data refuses to start without a real secret, or with live sending and no https public address). **Task 173 (Docker) is the one October task left unticked:** the files are written and tested against what the server reads, but there is no Docker on the build machine to run them. 185 of 200 tasks are ticked.
- November tasks 188 and 195: three complete example desks (`examples/desks/`: shop, software, service) with settings, teams, routing, articles, saved replies and made-up conversations, each loaded into a new account and asked its own questions in `tests/example-desks.test.ts`; a first-run guide for an empty account with six steps ticked from the account's own data, loading an example from the screen, and removing the example conversations again. Walked in a browser on a brand-new account on a real (not demo) server in a throwaway data folder. Found and fixed on the way: a subject on the "always a person" list got no AI answer on chat but still got an AI draft on email and text; it now gets none on any channel.
- November, start of 187: the documentation site builds locally (`npm run docs`, 54 pages into `site/`); its test waits on the remaining November documents.
- November, release candidate 1: tasks 187, 189, 190, 192, 193, 194, 197 to 200. The documentation site builds locally into 62 pages with every link checked (`npm run docs`, `tests/release.test.ts`). A licence check of all 307 installed packages finds no copyleft one (`docs/licences.md`). `scripts/check-tasks.mjs` holds `TASKS.md` and `KNOWN_ISSUES.md` to each other. Written: ten products to build, a sourced comparison page, the changelog, a release note, the community use case, two blog drafts, `SUPPORT.md` (maintainer not named), and the one-page summary for the owner (`docs/release/1.0-rc.md`). **197 of 200 tasks are ticked.** Not done, each with its reason in `KNOWN_ISSUES.md`: 173 (Docker never run), 191 (no second machine), 196 (no maintainer named). The tag `v1.0.0-rc.1` is on the private repository only. Nothing is published.
- After the release candidate: `TASKS-NEXT.md` holds the next list, tasks 201 to 240, written from `KNOWN_ISSUES.md` and the open review findings. Ten of them (231 to 240) need the owner, a key or a host and are skipped until then. A clean clone of the private repository installed from the lock file, passed its tests (560 passed, 5 skipped) and started its demo.
- Next list, task 201: every confirm, prompt and alert box of the browser (46 of them) is replaced by a labelled dialog or a spoken notice in the page. Walked by script in a browser; a test fails if a pop-up box comes back.
- Next list, task 202, and a flaw found on the way: the idle time-out counted the desk's own five-second refreshes as use, so a desk left open was never signed out. Background requests no longer count (security finding F23, fixed and tested). On top of that: a warning with about two minutes left and a way to stay signed in. The warning dialog was not walked in a browser.
- Next list, tasks 203 and 204: one spoken sentence when a refresh brings a new message or a conversation that needs a person, and silence otherwise; a switch to turn single-key shortcuts off. Tested as functions; not heard through a screen reader.
- Next list, tasks 205 and 206 (security findings F9 and F10, now fixed): a visitor key must be 16 to 64 characters with at least six different ones; a post to the inbound mail addresses must carry its time, signed with the body, and is refused when more than five minutes old. This changes what a forwarder sends (two headers, see `examples/forwarding/README.md`); the simulate script and the forwarding example were updated and the simulate script was run against the demo.
- Next list, tasks 208 and 209 (security finding F20, now fixed by a safer kind of key): a `draft_only` API key can file messages, add notes, leave drafts and write articles only as drafts, and cannot make an article live, edit a live one or take one down; keys can have an end date (migration step 5); what each key wrote can be listed from the audit trail (`tests/public-api.test.ts`).
- Next list, task 213: an account's own word list for search ("item, helmet"; "refund, money back"; migration step 6), kept on the Knowledge page, and words that ask but name nothing left out of scoring. The demo's two famous misses ("Can I return a helmet?", "Can I get a refund?") are now answered from the Returns article; the fixed question set went from 31 to 32 of 40 right with still 0 wrong (`tests/knowledge.test.ts`, `docs/eval/latest.md`).
- Next list, task 216: the check on a model's answer now also catches a sentence that reuses the article's words to say the opposite (a flipped "not", or one of twelve listed opposites such as open and closed). Twenty reversed sentences caught, twelve faithful ones let through, and on website chat a reversed answer is not shown (`tests/quality.test.ts`). A narrow guard, run against a fake model server only.
- Next list, tasks 219 and 220: "Try a question" on the Knowledge page shows what the chat would say right now, the article it would use, and why not when it would not (nothing found, not enough found and which word is missing, a listed subject, a request for a person, an answer the check stopped), with nothing filed. Walked in a browser. The guide `docs/why-the-ai-did-not-know.md` explains the six reasons (`tests/knowledge.test.ts`).

## Proven (by automated test unless it says otherwise)

- The wall between accounts is on by default, in every table, at the database and at the API (`tests/wall.test.ts`).
- Website chat answers from live articles, says "I do not know" otherwise, hands off to a person (`tests/webchat.test.ts`; also walked in a browser).
- Email in: signed post and signed address accepted, bad ones refused, draft made, nothing sent (`tests/email-in.test.ts`; also by `scripts/simulate.mjs`).
- Text in: carrier signature required always, right account by line, draft made (`tests/text-in.test.ts`; also by the simulate script).
- Nothing is sent without a yes; only the door calls a carrier; the catcher holds everything when no keys are set (`tests/no-send-without-yes.test.ts`).
- The same message cannot go twice, including four presses at once (`tests/send-once.test.ts`).
- Opt-outs: stop words, plain requests, strict read (`tests/opt-out.test.ts`).
- Drafts, take over, audit trail, enquiry form, staff alerts (`tests/desk.test.ts`).
- Tickets: every status move, assignment inside the account only, tags, notes that can never be sent or seen by a visitor, saved replies, search that stays inside the account (`tests/tickets.test.ts`; tag and search also walked in a browser).
- Rate limits, stand-in model with no network, model call shape against a fake server, made-up demo data (`tests/limits-and-model.test.ts`).
- Each of the three send rules was broken on purpose once and the tests failed, then restored.
- A clean clone of the private repo installs, starts and passes its tests.

## Not proven

See `KNOWN_ISSUES.md` items 1 to 7. In short: no real model, no real carrier, no real forwarder, not hand-tested by the owner, one laptop only.

## In progress

- Nothing half-done. The tree is clean at the last commit.

## Next task

- V1 audit fixes that need no ruling, in this order: a CI workflow (C2); the 14 silent catches (B5); `ARCHITECTURE.md` (A1); `quality/CLAIMS.md` with every README claim, and a README cut to what is proven (L1, L2); more tests so that removing the approval check turns more than one red (F4); `CODE_OF_CONDUCT.md`; a check of `.env.example` against the code (L4); time taken on model calls and a command that prints them (J2). Each gets a line in `quality/EVIDENCE.md`.

## Skipped because they need a key, a carrier or the owner

- No task has been skipped outright. These were done against fake or local test servers only, and need the owner's key, mailbox or carrier to be proven for real:
  - the one-click deploy file (184): valid against the host's published schema, never deployed;
  - translated drafts (179): run against a fake model server only; no translation by a real model has been read by anyone; the Spanish screen labels were not read by a native speaker;
  - Docker (173): `Dockerfile` and `compose.yaml` are written and the compose file parses, but neither was run: there is no Docker on the build machine. To prove it: `docker compose up -d`, then `curl localhost:4100/health`, and record the output;
  - the tool server (168): tested with a scripted client only, never with a real AI app;
  - the importers (163 to 166): proven on made-up files in each product's published shape, never on an export from a real account;
  - the model call in both shapes (tasks 5, 49, 57), meaning search (47), the injection set against a live model (55), suggestions from a model (69);
  - the eval score (50) is for the stand-in model and word search; run `npm run eval` with a key to measure a real model;
  - the mailbox connection (77) and everything that sends email (79, 82 to 88): proven against local test mail servers with no encryption, never against a real mail provider;
  - text sending, delivery reports and pictures (98, 100, 101): run against a fake carrier server only;
  - actions (109 to 113): run against a fake outside system only; no real shop or billing system has been connected;
  - form filling (114 to 117): proven on a form built for the tests, not on real-world forms;
  - Word forms (118): not built; the sibling FormFill project it was to come from is not published;
  - the analysis notebooks (129 to 132): run on made-up data with planted effects, never on real support data; they need Python libraries that are not part of `npm install`;
  - model cost (136): token counts are read from a fake model server's replies; no real bill has been compared;
  - single sign-on (142): proven against a local identity server written for the tests, not against a real identity provider;
  - the WhatsApp plug-in (99): written from the provider's published shapes and run against a fake provider only.

## Notes for whoever continues

- Laptop rule: one job at a time, `nice -n 10` on installs and tests, check `uptime` first.
- Never send a real email or text. Never create a public repo. No long dashes anywhere; `npm run scan` enforces it.
- The parent engine is read-only reference; see `docs/PROVENANCE.md`.
