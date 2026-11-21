# Quality audit of V1, against QUALITY.md

Date: 2026-11-21. Commit audited: `da32765`. Scope: V1, the December tasks (1 to 24). Audited by the build session that wrote the code, which is a weakness of this audit and not a strength.

**Verdict: V1 does not pass its gate. It does not pass level 1 either.** Seven of the nineteen level 1 checks fail, five are not verified, and seven pass or do not apply. The evidence is in `quality/EVIDENCE.md`. Nothing below was fixed in the commit that adds this file: this is the list to fix from.

Four of the failures are not bugs but places where the product as designed and the owner's rules disagree. Those need the owner's ruling before any code changes, and are listed first.

## Needs the owner's ruling

| # | Check | The conflict | The choices |
|---|---|---|---|
| R1 | **A4** no word matching decides meaning | Inbox decides meaning by word matching in many places. It is how a text saying "stop" is recognised, how "I want a person" is recognised, how the "always a person" and "never say" lists work, how routing rules by word work, how a thank-you is recognised, how automatic mail is recognised, how the customer's language is guessed, how search scores a question, and how an answer is checked against its source. `git grep` counts 183 uses of `.test(`, `.match(`, `.includes(`, `.startsWith(`, `.exec(` or `new RegExp` in `src/`; an unknown share are formats only. No allowlist exists and `scripts/check-no-word-decisions.mjs` does not exist | (a) The model reads every inbound message and returns a typed result (stop request, asks for a person, topic, language); code acts only on that. Then nothing works without a model key, the stand-in cannot do it, and a stop request depends on a model call succeeding. (b) Keep a short, reviewed list of exact stop keywords as a "format" exception, because carriers define them as keywords, and move everything else to the model. (c) Rule that A4 does not apply to this product. The session recommends (b) and will not choose |
| R2 | **K3** nothing deletes a user's rows | Deleting one person's data, retention, discarding example data and undoing a merge all delete rows for good. Deletion on request was built on purpose (task 146), and privacy laws expect real deletion | (a) Erase stays a true delete, as a written exception to K3 with a receipt. (b) Erase becomes a mark plus a later purge. Everything else becomes a mark |
| R3 | **J4** cost and size never cut off work | Public addresses have hard limits: 15 chat messages per caller per 10 minutes, 300 per account per day, 800 characters a message, and a text over ten parts is refused. They exist to stop abuse and runaway cost. The daily cap silently closes a business's chat for the day | (a) Limits on strangers stay, as a written list an operator can change, and the account is warned before and told when one is hit. (b) Remove the per-account cap |
| R4 | **F4** anything that leaves the building waits for a yes | By default the website chat shows the visitor an answer built from live articles with no per-message yes. Email and text always wait. It has been in `KNOWN_ISSUES.md` (item 11) from the first day and is a setting | (a) Default becomes "every chat answer waits for a person". (b) Rule that an answer on the page the visitor is on, made only of published article text, is not "leaving the building" |

## Level 1 checks

| Id | Result | What was found | Fix |
|---|---|---|---|
| A2 | **Fail** | No boundary check and no CI. There is one module, so there is no boundary to break yet, but nothing enforces one | Add CI; add an import check when a second module exists |
| A4 | **Fail** | See R1 | After the ruling |
| A5 | Not verified | No record was kept of old paths removed. One known leftover: the legacy address `/api/inbound/text` beside `/api/inbound/channel/text` | Remove or justify; record with `git grep -c` |
| A6 | Partly | One send path: held by a test that reads the source for carrier calls. One place calls the model (`callModel`): not held by any check. One write path per table: not true and not checked | Add a build check per rule |
| B1 | Pass | Evidence B1 | |
| B3 | Not verified | No check over the schema. Known free-text or untyped values: `audit.detail`, `conversations.handoff`, `suggestion`, `verified_identity`, customer `fields` (all JSON) | Write the check; list the reviewed exceptions |
| B5 | **Fail, by one** | The audit found 14 places in `src/` that turned a failure into an empty value. Since then: an unreadable answer from a mail or text carrier, the connector or an action is a stated failure and never "sent"; a failed session read is a 500 and not "please sign in"; a failed sign-out is said; dropped errors are logged. `scripts/check-silent-catches.mjs` now finds every place an error is caught without being looked at (22) and holds each to a reviewed list with its reason (`quality/reviewed-catches.json`). One is listed as not acceptable and keeps the check failing: an invalid time zone silently becomes UTC (`hours.ts`). The same audit showed that saving desk settings quietly replaces several kinds of bad value with a default; that is V2 code and is to be fixed there | Fix the time zone default and the settings save when V2 is reached, or sooner if ruled |
| C2 | **Fail** | There is no CI. "Green" means "green on the build laptop" | Add a workflow that runs `npm ci`, `tsc`, the tests and the scans |
| F3 | Does not apply to V1 | The model is given no tools in V1 | |
| F4 | Pass for email and text; see R4 for chat | Broken on purpose: red (evidence C4). Only one test of ten went red, so the proof is thin | Add tests so that removing the approval check fails more than one |
| F5 | Pass | Broken on purpose: four tests red | |
| H2 | Pass | Evidence H2 | |
| I3 | Pass | Evidence I3. No CI to install with a frozen lockfile | With C2 |
| J1 | **Fail** | The audit trail records events (message in, draft, yes, sent, refused). It does not record the old and new value of a changed record, or the request | Decide the shape; add old and new values to change events |
| J2 | Partly | Model calls are recorded with their sizes (`model_calls`). Time taken is not recorded. Cost is worked out later in reports. No command prints them | Record time; add the command |
| J4 | **Fail** | See R3 | After the ruling |
| K1 | Pass locally | A database from the first commit upgrades to the shape of a new one (`tests/migrations.test.ts`). Not in CI | With C2 |
| K3 | **Fail** | See R2. 27 `DELETE FROM` statements in `src/` | After the ruling |
| M4 | Not verified | A phone layout exists. No change note names the phone side of each screen change | Start keeping the note |

## Level 2 checks that V1 needs, worst first

| Id | Result | What was found |
|---|---|---|
| C6, D1 to D4, E1 to E4, F1, F7 | **Fail** | No real model has ever answered. Every proof of the AI flow is the stand-in or a fake server. There is no `evals/README.md` with success criteria. The 40-question set is graded on which article was used, was written by the author of the code, and has never met a real model. **Gate item: a key** |
| L1, L2 | **Fail** | No `quality/CLAIMS.md`. The README makes claims with no pointer to proof. Until it is audited claim by claim, a notice at the top of the README says so |
| TASKS proofs | **Fail** | Five December tasks named a proof file that does not exist (`tests/draft.test.ts`, `takeover.test.ts`, `audit.test.ts`, `enquiry.test.ts`, `rate-limit.test.ts`). The tests exist, inside `tests/desk.test.ts` and `tests/limits-and-model.test.ts`. The task lines now name the real files. The ticks were given on a wrong pointer |
| A1 | **Fail** | No `ARCHITECTURE.md` |
| A3 | Not run | `knip` is not installed |
| A7 | Partly | Settings are read in one file (`src/server/env.ts`), but several modules also read `process.env` directly, and the built-in database keeps state on the app's own disk |
| B4 | Partly | Inputs are checked by hand in each handler. There is no schema per route, and no test that sends a malformed input to every route |
| B6 | Partly | Tested for the public addresses (`tests/security.test.ts`). Not for every known failure |
| C3 | Partly | The V1 tests assert on stored rows and the catcher. No table maps each README flow to its test |
| C4 | Pass at level 2 | Four deliberate breaks, each red (evidence) |
| C5, H4 | Partly | A scan for real-looking contact details passes. The name guard has no word list from the owner, so it cannot know a real name |
| C7, G1, G2 | Pass locally | `tests/wall.test.ts`, broken on purpose: red. Not in CI |
| H1 | Not run | `gitleaks` is not installed. The project's own scan is not a substitute |
| I1 | Pass for what ships | Evidence I1 |
| I2 | Partly | No copyleft licence found; no per-package notices file |
| J3 | Fail for V1 | `docs/perf/` has measured figures, with the stand-in only, so no cost or latency of a real turn |
| J5 | Partly | `/healthz` exists (the standard says `/health`). A hung model call: there is a timeout in the call; no test proves the visitor gets a clear message |
| K2, K5 | Partly | `docs/upgrading.md` exists (the standard says `UPGRADING.md`). No rollback target is named because there is no release |
| L3 | Fail | No CI runs the quick start in a fresh container |
| L4 | Not verified | No check compares `.env.example` with what the code reads |
| L5 | Not run | `lychee` is not installed. The docs site test checks links between its own pages only |
| L6 | **Fail** | No `CODE_OF_CONDUCT.md`. No named maintainer |
| M1 | Not run | `axe` was not run. The accessibility walk was a script written by the session |
| N1 | Fixed in this commit | `KNOWN_ISSUES.md` now lists every failing check above |

## Tests that mirror the code

These read the source text and assert on its wording. They pass if the string is there, whether or not the behaviour works. They are not proof of behaviour and must not be counted as such. They are outside V1 (all in early-built work) but are named here because the order asked for them.

| Test | What it does | What should replace it |
|---|---|---|
| `tests/accessibility.test.ts`, findings 2, 3, 4, 5, 8, 14, 15 | Greps `public/app.js`, `index.html` and `style.css` for strings | A browser run (`axe`, and a scripted keyboard walk) that fails when the behaviour fails |
| `tests/i18n.test.ts`, "only fixed labels" | Regex over `app.js` for calls to `T(` | Keep as a lint rule, not as a test of behaviour |
| `tests/deploy-files.test.ts` | Asserts the wording of the Dockerfile and compose file | Building and starting the container |
| `tests/public-api.test.ts`, "has no address that sends" (in part) | Greps the module for the names of send functions | The outcome test beside it (nothing in the outbox) is the real proof; keep that |
| `tests/tool-server.test.ts`, one assertion | Greps the tool server's source | The behavioural tests beside it |
| `tests/release.test.ts`, release files | Asserts sentences in documents | A document check, not a product test |
| `tests/licences.test.ts`, scan coverage | Asserts the text of a constant | Run the scan on a planted secret and see it caught |

Inside V1, one test of this kind: `tests/no-send-without-yes.test.ts` holds "only the door calls a carrier" by reading source files. It is a useful lint, and the outcome tests beside it are the proof.

## Claims in the README without proof

Not yet audited line by line. That is the next piece of work (L1). Known already:

- The test count in the README changes with every commit and was copied by hand.
- "Nothing goes to a customer without a yes" is true for email and text and not, by default, for website chat (R4). The README says so further down, not where the claim is made.
- Every feature after V1 is described as built. It is built early and unverified.

## Order of work from here

1. This audit, `VERSIONS.md`, `quality/EVIDENCE.md`, the corrected task list. Done in this commit.
2. Wait for nothing on what needs no ruling: CI (C2, I3, K1, L3), the 14 silent catches (B5), `ARCHITECTURE.md` (A1), `quality/CLAIMS.md` and the README (L1, L2), the thin F4 proof, `CODE_OF_CONDUCT.md`, the settings check (L4), J2.
3. On the owner's rulings: A4, K3, J4, F4.
4. On a key: the first real-model run and the eval criteria.
5. Re-audit, then the owner's hand test, then the tag `v1`.
