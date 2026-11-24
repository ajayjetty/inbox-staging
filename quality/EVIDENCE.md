# Evidence

One entry per check of `QUALITY.md`: the id, the date, the commit, the command, and what it printed. Only checks that were actually run are here. A check with no entry has no evidence.

The newest evidence is the section "V1 audit at e5a55c2". The table after it is the first audit, kept as history: it describes older commits and several of its failures are since fixed.

## V1 audit at e5a55c2

CI run (private): https://github.com/ajayjetty/inbox-staging/actions/runs/45055949923

| Id | Where | Command | Output |
|---|---|---|---|
| B1 | CI | `npx tsc --noEmit` | success |
| A2, A3, A4 list, A6, B3, B5, I2, L1, L4, L5, H4 scan | CI | `npm run quality` | success. 15 claims, 38 settings, 173 packages in the notices, scan clean |
| C2 | CI, built-in database | test step | `55 files`, `600 passed, 5 skipped` |
| C2, C7, K1 | CI, Postgres as a non-superuser | test step | `602 passed, 3 skipped` |
| I1 | CI | `npm audit --omit=dev` | `found 0 vulnerabilities` |
| H1 | CI | gitleaks 8.30.1 over all history with `.gitleaks.toml` | `no leaks found` |
| L3, M1 | CI | quick start, then `scripts/a11y.mjs` | 24 screen checks at two widths, 0 serious or critical |
| C1 | Laptop, clean clone | `npm ci`, `npx vitest run`, no key | `55 passed`, `600 passed, 5 skipped` |
| B2 | Laptop | `git grep -c` of the pattern in the first audit, over `src/` | `1` |
| D2 | Laptop | `npx tsx scripts/eval-v1.mts`, no key | 15 of 15, **stand-in only**: proves the graders, not a model |
| C6, D2, D4, J3 | Control session, at `edfb7a4` | `npx tsx scripts/eval-v1.mts` with a key, `claude-haiku-5-5` | **15 of 15**, 40 calls, 9,192 tokens in, 4,464 out, 35,144 ms, about $0.003 (`evals/latest-real.md`). Earlier run: 14 of 15 |
| C6, D2, D4, J3 | Control session, at `dae56e2` | the same, after the answer check became a model call | **15 of 15**, 48 calls, 11,767 tokens in, 4,531 out, 40,382 ms (`evals/latest-real.md`) |
| N3 readiness | Laptop, Chrome, by script, at `edfb7a4` | `MANUAL_TEST.md` steps 1 to 19 on a fresh demo | 19 of 19, 0 page errors. Not the owner's hand test |

C4, each rule broken on purpose, a named test run, the file restored:

| Break | Test file | Result |
|---|---|---|
| Approval check removed | `no-send-without-yes` | 1 failed, 9 passed |
| `draft.approved_by` guard removed | `no-send-without-yes` | 1 failed, 9 passed |
| Approved-words guard removed | `no-send-without-yes` | 1 failed, 9 passed |
| Send-once key made random | `send-once` | 4 failed, 3 passed |
| Wall row rule opened | `wall` | 4 failed, 4 passed |
| Opt-out refusal unreachable | `opt-out` | 2 failed, 5 passed |
| Erase hide rule opened | `privacy` | 1 failed, 13 passed |

## First audit (history)

| Id | Date | Commit | Command | Output |
|---|---|---|---|---|
| B1 | 2026-11-21 | da32765 | `npx tsc --noEmit; echo $?` and `grep '"strict"' tsconfig.json` | `0`; `"strict": true` |
| B2 | 2026-11-21 | da32765 | `git grep -c -E '\bany\b\|@ts-ignore\|@ts-expect-error\|as unknown as' -- 'src/*.ts' \| awk -F: '{s+=$2} END{print s}'` | `1` in `src/`. The same over every `.ts` and `.mts` file gives `8` (the rest are in tests). The pattern as written misses `: any` inside generics; a wider count has not been taken |
| B5 | 2026-11-21 | da32765 | `git grep -n -E 'catch *\(?[a-z_]*\)? *\{ *\}' -- src public scripts \| wc -l` | `0` empty catch blocks. **But** `git grep -n -E '\.catch\(\(\) => (\{\}\|undefined\|null\|\[\]\|\(\{[^)]*\}\))\)' -- src \| wc -l` gives `14` in `src/` (30 with `public/`): failures swallowed into an empty value. **Fails** |
| C1 | 2026-11-21 | 33b8c03 | `gh repo clone ajayjetty/inbox-staging repo && cd repo && npm ci && npx vitest run` with no key set | `Test Files 52 passed (52)`, `Tests 560 passed \| 5 skipped (565)`. On the same laptop, not a clean machine |
| C4 | 2026-11-21 | da32765 | In `src/server/sendDoor.ts`, `const why = approvalRefused(o.approval)` replaced by `null`; `npx vitest run tests/no-send-without-yes.test.ts`; file restored | `Tests 1 failed \| 9 passed (10)`. Red, but by one test only |
| C4 | 2026-11-21 | da32765 | In `src/server/sendLedger.ts`, a random number added to the send-once key; `npx vitest run tests/send-once.test.ts`; restored | `Tests 4 failed \| 3 passed (7)` |
| C4 | 2026-11-21 | da32765 | In `src/server/db.ts`, the row rule changed to `USING (true)`; `npx vitest run tests/wall.test.ts`; restored | `Tests 4 failed \| 4 passed (8)` |
| C4 | 2026-11-21 | da32765 | In `src/server/sendDoor.ts`, the opt-out refusal made unreachable; `npx vitest run tests/opt-out.test.ts`; restored | `Tests 2 failed \| 5 passed (7)` |
| V1 tests | 2026-11-21 | da32765 | `npx vitest run tests/wall.test.ts tests/webchat.test.ts tests/email-in.test.ts tests/text-in.test.ts tests/no-send-without-yes.test.ts tests/send-once.test.ts tests/opt-out.test.ts tests/desk.test.ts tests/limits-and-model.test.ts tests/scan.test.ts` | `Test Files 10 passed (10)`, `Tests 80 passed (80)` |
| H2 | 2026-11-21 | da32765 | `git ls-files \| grep -E '(^\|/)\.env($\|\.)' \| grep -v example` | prints nothing |
| I1 | 2026-11-21 | da32765 | `npm audit --omit=dev` | `found 0 vulnerabilities`. With development packages there are moderate findings in the test runner (KNOWN_ISSUES 45) |
| I2 | 2026-11-21 | da32765 | `node scripts/check-licences.mjs --check` | `307 packages: 173 the server runs, 134 for development and tests only.` exit 0. No `THIRD_PARTY_NOTICES` file is generated: `docs/licences.md` is a summary by licence, not a list by package |
| I3 | 2026-11-21 | da32765 | `git ls-files \| grep -c -E 'pnpm-lock.yaml\|package-lock.json\|yarn.lock'` | `1` |
| K3 | 2026-11-21 | da32765 | `git grep -n -i -E 'delete from' -- src \| wc -l` | `27`. They include `customers`, `conversations`, `consents`, `attachments`, `outbox`, `sent_messages`. **Fails** |
| A8 | 2026-11-21 | da32765 | `git ls-files 'src/*.ts' 'public/*.js' \| xargs wc -l \| sort -rn \| head` | largest: `public/app.js` 954, `src/server/inbound.ts` 628. None over 1,500. Many lines are several hundred characters long, which the line count hides |
| L6 | 2026-11-21 | da32765 | `ls LICENSE SECURITY.md CONTRIBUTING.md CODE_OF_CONDUCT.md CHANGELOG.md` | `CODE_OF_CONDUCT.md: No such file or directory`. No named maintainer. **Fails** |
| A1 | 2026-11-21 | da32765 | `ls ARCHITECTURE.md` | `No such file or directory`. **Fails** |
| tools | 2026-11-21 | da32765 | `which gitleaks knip lychee syft osv-scanner` | none found. H1, A3, L5, I4 have **not been run** |
| B5 | 2026-11-21 | the commit after f7bebf5 | `node scripts/check-silent-catches.mjs; echo $?` | `22 places catch an error without looking at it; 20 are reviewed.` `PROBLEM: hours.ts "catch { return "UTC"; }" is on the list as not acceptable and is not fixed yet` exit `1`. The 14 found in the audit: 9 fixed (a stated failure in place of an empty value, with tests in `tests/quality-checks.test.ts` and `tests/ops.test.ts`), 4 reviewed with reasons, 1 logged. **Still fails**, by one known site that belongs to V2 |
