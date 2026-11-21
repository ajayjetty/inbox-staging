# The wall between accounts, and the test that keeps it up

*Draft. Not published.*

If one install serves two businesses, the worst thing it can do is show one of them the other's customers. Most software prevents this with discipline: every query remembers to say `WHERE account_id = ...`. Discipline works until the day someone writes a search box in a hurry.

Inbox does not rely on remembering. This post is about what it does instead, and about the test that would fail if we broke it.

## The rule lives in the database

Every table that holds a business's data has a rule in Postgres itself: a row can be read or written only when its account matches the account named for the current transaction. The rules are *forced*, which means they apply even to the role that owns the tables.

The application then does two things at the start of every piece of work:

1. it switches to a role that has no power to bypass or change those rules;
2. it names one account for the length of the transaction.

After that, a query that forgets to mention an account does not leak. It returns that account's rows, and only those. A query run with no account named returns nothing at all. An insert carrying another account's number is refused by the database with an error, not filtered by our code.

There is a second way in for the few jobs that must look across accounts, such as finding which account a text line belongs to before any account is known. That door is a separate function, and a test holds the list of files allowed to call it. Adding a caller means changing the test, which means someone has to look.

## The test

`tests/wall.test.ts` starts a database with two made-up businesses, a bike shop and a stationer, each with conversations, customers and articles. Then:

- For **every** walled table, it reads all rows as the first account, as the second, and with the rules bypassed. Each account must see only its own, and the two together must add up to everything. A table where an account sees a stranger's row fails by name.
- With no account named, every table must come back empty.
- An insert into the other account must be refused. An update or delete aimed at the other account's rows must touch nothing, and the test then checks the rows are still there.
- The application role must be unable to read the sign-in tables or to switch the rules off.
- At the web addresses, a person signed in to one account asks for the other's conversations by number, tries to reply to them and approve their drafts. Every one must fail.

## The part that matters most: the table nobody has written yet

A test that lists today's tables protects today's tables. The leak that actually happens is the table added next month.

So the test does not trust its own list. It asks the database for every table with an `account_id` column and compares. A table that holds account data and is not on the walled list fails the run. A table that is on the list but whose rules are not forced fails too.

We proved that check works the blunt way: the test itself creates a table called `forgotten_notes` with an account column and no rules, confirms the check names it, and drops it. Then it switches the rules off on a real table, confirms the check names that, and switches them back.

## What the wall is not

It is a wall between accounts inside the application. It is not a wall between the businesses and whoever runs the server: that person can read the database file. Accounts on one install also share one process, one secret and one set of provider keys. `docs/many-accounts.md` says when that is fine and when a business should have an install of its own.

It has also only been attacked by us. The review in `docs/security/review.md` lists "break the wall" as the first thing an independent reviewer should try.

## Why write about a test

Because "we take isolation seriously" is a sentence, and a test is a thing you can run. Clone the repository, run `npm test`, then delete one of the row rules from the schema and run it again. The second run should fail and tell you which table. If it does not, that is a bug we want to hear about.
