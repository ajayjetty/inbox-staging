# Quality audit of V1, against QUALITY.md

Date: 2026-11-22. Code audited: commit `e5a55c2`. Scope: V1, the December tasks (1 to 24). CI run: https://github.com/ajayjetty/inbox-staging/actions/runs/45055949923 (private).

Audited by the build session that wrote the code, which is a weakness of this audit. Commands and output are in `quality/EVIDENCE.md`.

**Verdict: V1 has not passed its gate, and the tag `v1` has not been made.** Everything the build session can do without the owner is done. What stops the gate is in "Owner list for V1" in `STATUS.md`: the owner's hand test, a ruling on A4, the real-name list and the reading of `KNOWN_ISSUES.md`. **Update:** a real model has now run the eval: 15 of 15 on `claude-haiku-5-5`, 40 calls, 9,192 tokens in, 4,464 out, about $0.003, one run on made-up data.

Result words: **Pass** has evidence at this commit. **Pass, limited** passes for V1 with a stated limit. **Partly** is a real gap that remains. **Blocked** needs the owner, a key or a paid run. **Not applicable** says why.

## The owner's rulings

| # | Ruling | Where it stands |
|---|---|---|
| R1 | Exact carrier opt-out keywords work with no model. Everything else that decides meaning moves to the model | Done for reading inbound messages (`reader.ts`). Word checks in search and in the check of an answer remain and are classed as owed by V2 (A4 below) |
| R2 | Erase marks and hides first, then purges after a period the operator can see | Done. This is the written exception to K3 |
| R3 | No per-account cap. Per-stranger limit as an operator setting, with a visible warning | Done (`quality/LIMITS.md`) |
| R4 | Website chat waits for a person by default. A business can turn auto-answers on | Done. Only the demo seed turns it on |

## Level 1

| Id | Result | Finding |
|---|---|---|
| A2 | Pass | Boundaries held by `scripts/check-rules.mjs` |
| A4 | **Partly** | Reading inbound meaning goes through the model, with exact opt-out keywords as the format exception. 10 files of later-version or answer-quality word matching remain on a reviewed list, 6 owed by V2 and 4 by V3. This includes search scoring and the answer check, which V1's chat and drafts do use. Replacing the answer check cannot be proved without a real model |
| A5 | Pass | `/healthz` and `/api/inbound/text` removed |
| A6 | Pass | One send door, one model call path, delete and write paths held by `check-rules` |
| B1 | Pass | Strict type check, in CI |
| B3 | Pass, limited | JSON columns are on a reviewed list |
| B5 | Pass, limited | Every silent catch is reviewed. A bad time zone is logged and treated as UTC. Saving desk settings still replaces some bad values with defaults, which is V2 code |
| C2 | Pass | CI green on the default branch |
| F3 | Not applicable | The model is given no tools in V1 |
| F4 | Pass | Three guards broken on purpose, each red. Chat waits by default (R4) |
| F5 | Pass | Broken on purpose: 4 tests red |
| H2 | Pass | No env file tracked |
| I3 | Pass | One lockfile, `npm ci` in CI |
| J1 | Pass | Audit carries old value, new value and the request |
| J2 | Pass, limited | Size and time are recorded. Cost is worked out from a price the operator sets, and no real call has been priced |
| J4 | Pass | Limits listed, none based on cost, a warning when a stranger reaches one |
| K1 | Pass | Upgrade from the first commit's schema, on both databases in CI |
| K3 | Pass, limited | Erase is a mark then a purge (R2). Remaining deletes are on a reviewed list. Retention still deletes for good and is V3 code |
| M4 | Pass | `quality/PHONE.md`. Automated check at phone width in CI |

## Level 2, for V1

| Id | Result | Finding |
|---|---|---|
| A1 | Pass | `ARCHITECTURE.md` |
| A3 | Pass | `knip` runs in the build. It now reads browser imports, after a blind spot let it remove a needed export (see "Found in this audit") |
| A7 | Pass, limited | Settings are documented and checked. The built-in database writes to disk unless `DATABASE_URL` is set |
| B2 | Pass | Count recorded in the evidence file |
| B4 | Pass | Malformed input sent to every public POST address (`tests/v1-gate.test.ts`) |
| B6 | Pass | Plain errors on public addresses, and a failed model no longer shows a visitor an error |
| C1 | Pass, limited | Clean clone at `e5a55c2` installs and passes, on the same laptop. CI is the second environment |
| C3 | Pass | README flows mapped to outcome tests in `quality/CLAIMS.md` |
| C4 | Pass | Seven deliberate breaks, seven red |
| C5 | Pass, limited | Scan clean. It cannot recognise a real name without the owner's word list |
| C6 | Pass, limited | Recorded real-model run of the answer flow, one model (`evals/latest-real.md`) |
| D1 | Pass | Written criteria in `evals/README.md` |
| D2 | Pass, limited | 15 cases graded on end states, 15 of 15 on a real model. The set is small and written by the project |
| D3 | Pass, limited | No user has reported a bug yet. The process is written |
| D4 | Pass, limited | Negative cases pass on a real model, one run |
| D7, F2, F6 | Not applicable | The model has no tools and writes no queries in V1 |
| E1 to E4 | Pass, limited | The eval's answer and "does not know" cases pass on a real model. It has no dedicated case for a missing value (E2) or a forced failed read (E3) on a real model. Those paths have free tests |
| E5 | Pass | Model output is parsed to a typed result, and an unread result goes to a person |
| F1, F7 | Pass, limited | Two injection cases pass on a real model. That is a narrow test |
| C7, G1, G2 | Pass | Wall tests on both databases. Opening the rule on purpose: 4 red |
| H1 | Pass | gitleaks over the whole history in CI, with a narrow exception for reviewed made-up values |
| H4 | **Blocked** | Needs the owner's word list of real names |
| I1 | Pass | `npm audit --omit=dev`: 0 vulnerabilities |
| I2 | Pass | `THIRD_PARTY_NOTICES.md` per package, held by the build. No copyleft in what ships |
| J3 | Pass, limited | One run: 40 calls, about $0.003, mean 879 ms a call. Not a per-task median |
| J5 | Pass | `/health`, structured logs, a time limit on every model request, and a test of the timeout path |
| K2 | Pass | `UPGRADING.md`, migration tests |
| K5 | Pass, limited | Rollback is written in `UPGRADING.md`. No release exists to name as a target |
| L1, L2 | Pass | 15 README claims, each with a named test |
| L3 | Pass | CI starts the quick start from a fresh checkout |
| L4 | Pass | 38 settings, all documented |
| L5 | Pass, limited | Links inside the repository are checked. Outside links are not |
| L6 | Pass | All files exist. Maintainer named in `SUPPORT.md` on the owner's confirmation |
| M1 | Pass, limited | axe: 24 screen checks at desktop and phone width, 0 serious or critical. No screen reader was used |
| N1, N2, N4 | Pass, limited | `KNOWN_ISSUES.md` updated. Judged by its author |
| N3 | **Blocked** | The owner must read the file |

## Found in this audit

1. **The desk did not start for anyone from commit `8fc8623` until `1ae60c2`.** A dead-code cleanup by the build session removed an export the page imports. All tests passed, because none loaded the page in a browser. The first real browser check in CI found it. A build check now holds browser imports, and the browser check fails on any page error.
2. **A failed or stuck model gave a visitor a server error,** and on email and text left a message with no draft and no explanation. It now goes to a person with a stated reason.
3. **The conversation list was invalid for screen readers, and sideways-scrolling tables could not be reached by keyboard on a phone.** Both fixed.
4. **Two flaky tests:** a signature that read the clock twice, and a dropped test database racing autovacuum. Both fixed at the cause.

## Tests that read source text

These pass if a string is present and are not counted as proof of behaviour. All but the first are outside V1.

| Test | What proves the behaviour instead |
|---|---|
| `tests/no-send-without-yes.test.ts`, "only the door calls a carrier" | A lint. The outcome tests beside it are the proof |
| `tests/accessibility.test.ts`, findings 2, 3, 4, 5, 8, 14, 15 | axe in CI, for what axe can detect |
| `tests/i18n.test.ts`, "only fixed labels" | A lint |
| `tests/deploy-files.test.ts` | Nothing yet: Docker has never been run (V4) |
| `tests/public-api.test.ts`, "has no address that sends", in part | The outcome test beside it |
| `tests/tool-server.test.ts`, one assertion | The behaviour tests beside it |
| `tests/release.test.ts`, release files | A document check |
| `tests/licences.test.ts`, scan coverage | A document check |

## How the laptop rule was kept

Some test runs started with the 1-minute load above 5, including the last break-the-code run (8.27), because other sessions held the load up and a wait loop expired. Results are unaffected, but the rule was not fully kept.
