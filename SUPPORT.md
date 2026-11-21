# Maintainer, support and reporting a problem

## Maintainer

**Not yet named.** Inbox has not been published, and the person who will look after it in public is the owner's to name. Until this line carries a name and a way to reach them, treat the project as unmaintained outside its owner's own use. (Task 196 in `TASKS.md` stays open for this.)

## What support there is

None is promised. This is free software under the MIT licence, which says in plain words that it comes with no warranty. There is no hosted service, no paid support, and no promised reply time.

What a published project should say here, for the owner to fill in or strike out before publishing:

- where questions go (an issue tracker, a discussion board);
- how quickly a maintainer aims to answer, if at all;
- which versions get fixes;
- whether paid help exists, and from whom.

Writing a support promise that nobody keeps is worse than writing none, so none is written.

## Reporting a security problem

Do not open a public issue. See `SECURITY.md`: until a contact is named, report it privately to the repository owner through the repository host.

## Reporting anything else

Until the project is published there is nowhere public to report to. If you have this code, you have it from its owner: tell them.

A useful report says: what you did, what you expected, what happened, the version (`git log -1 --format=%h`), which database (built-in or a Postgres server), and whether a real model or the stand-in was in use. If it is about a message that was or was not sent, include the lines from the Audit trail for that conversation; they carry no message text.

## Before you report

- `KNOWN_ISSUES.md` lists what is known not to work.
- `STATUS.md` lists what was only ever tested against a stand-in.
- `npm test` should pass on a clean clone. If it does not, that is the report.
