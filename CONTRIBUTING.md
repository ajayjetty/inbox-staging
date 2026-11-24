# Contributing

Thank you for looking. A few rules keep this project trustworthy.

## The rules that do not bend

1. Nothing goes to a customer without a person's yes. Do not add a path that sends on its own. If you add a new kind of outgoing message, it goes through `sendToCustomer`.
2. Every new table that holds account data goes in `WALLED_TABLES` in `src/server/schema.ts`. The wall test fails otherwise.
3. Tests need no key and make no network call. Use the stand-in model and the catcher, or a fake carrier.
4. Made-up data only: addresses at `example.com` or `.example`, phone numbers in the 555-01xx range. `npm run scan` checks.
5. Never send a real email or text from a test or a script.
6. Plain words in everything a user reads. No long dashes.

## Working on it

```bash
npm install
npm test          # all tests, 2 workers at most
npm run typecheck
npm run scan
npm run demo
```

`npm run quality` runs the build checks. CI also runs the tests on Postgres, a dependency audit, a secret scan and an accessibility check.

Work goes version by version (`VERSIONS.md`). A task is done when its proof exists: a passing test, a document, or a recorded manual walk. Add anything that does not work to `KNOWN_ISSUES.md`. A new README claim needs a row in `quality/CLAIMS.md` naming its test.

## Reporting

Use the issue templates for bugs and ideas. **Never report a security problem in a public issue:** see `SECURITY.md`.

## Pull requests

Use the pull request template. Say what changed, how you proved it, and what you did not check. A change to the send door, the ledger, opt-outs or the wall needs a test that fails without the change.
