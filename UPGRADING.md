# Upgrading Inbox

## The short version

1. Make a backup (`scripts/backup.mts`). Keep it until you are happy with the new version.
2. Stop the server.
3. Get the new code and run `npm ci`.
4. Start the server. It upgrades the database itself, in numbered steps, and says what it did.
5. Run the hand checks at the end of this page.

There is no separate "migrate" command. Starting the server is the upgrade.

## What happens at start

The database keeps a list of the numbered steps it has had (`schema_migrations`). At every start the server runs the steps it has not had, in order. Each step runs inside one transaction: if a step fails, the database is left exactly as it was before that step, the server does not start, and the error says which step. Fix the cause and start again; it picks up at the same step.

When steps ran, the start-up lines say so:

```text
[database] upgraded from step 1 to 2
[database] 3 draft(s) left through the API were re-marked so they are no longer treated as satisfaction questions
```

A database made before steps were counted (any copy from before October 2027) is brought up to date by step 1: missing tables and columns are added, rules on values are brought in line, and audit rows written before the tamper check existed are sealed as they stood.

## The version check

If the database has had a step this copy of the code does not know, it was last opened by a **newer** copy. The server refuses to start and changes nothing:

```text
This database was last opened by a newer copy of Inbox (step 7). This copy knows up to step 5. Upgrade the code. Nothing was changed.
```

Old code on a newer database could write rows the newer code does not expect, so this is refused rather than risked. The same check applies to a backup: a backup from a newer copy is not restored by an older one.

## Going back

There is no step back down. To return to an older version, restore the backup you made before upgrading into an empty database, and run the older code against that. Anything that happened after the backup is not in it.

## More than one server process

All processes must run the same version. Stop them all, upgrade, start one, wait for it to finish its steps, then start the rest. Two processes starting at the same moment on an old database is not tested.

## Moving from the built-in database to a Postgres server

This is a backup and a restore:

```bash
INBOX_DATA_DIR=./data npx tsx scripts/backup.mts backups/before-move.jsonl.gz
```

```bash
DATABASE_URL=postgres://inbox:password@localhost:5432/inbox npx tsx scripts/restore.mts backups/before-move.jsonl.gz
```

Then start the server with `DATABASE_URL` set and the **same** `INBOX_SECRET`. People sign in again. The role in `DATABASE_URL` must own its database and be allowed to create one role (`inbox_app`); it does not need to be a superuser.

## Hand checks after an upgrade

- Sign in. Open a conversation from before the upgrade: its messages, notes and files are there.
- **Audit trail**, "Check the trail has not been changed": it passes.
- Sign in as a second account if you have one: it sees only its own data.
- `curl localhost:4100/health` answers `{"ok":true}`.
- Leave live sending off (the catcher) for the first hour if you can, and send yourself one test reply.

## What is tested, and what is not

Tested (`tests/migrations.test.ts`): a new database; an upgrade from the schema of the very first commit, compared column by column, rule by rule and index by index with a new database, on both kinds of database; a failing step that changes nothing; a newer database refused untouched.

Not tested: an upgrade of a large or long-lived database, an upgrade while requests are arriving, two processes upgrading at once, and a database someone has changed by hand.

## For people changing the code

`src/server/schema.ts` is frozen, and a test holds its fingerprint. To change the database, add a numbered step at the end of `MIGRATIONS` in `src/server/migrations.ts`. Never edit a step that has shipped: a database that has had it will not run it again.

## Rolling back

There is no step back down for a database. To go back: stop the server, get the earlier code and run `npm ci`, restore the backup made before the upgrade into an empty database (`scripts/restore.mts`), and start the server. Anything written after that backup is lost. No release has been published yet, so there is no named rollback target. Each release note will name one.
