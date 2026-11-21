# Evidence

One entry per check of `QUALITY.md`: the id, the date, the commit, the command, and what it printed. Only checks that were actually run are here. A check with no entry has no evidence.

There is no CI. Every run below was on the build laptop. That alone fails C2.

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
