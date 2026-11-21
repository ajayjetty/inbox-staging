# A year of building in the open: what worked and what did not

*Draft. Not published. Read the first section before the title.*

## The title is not quite true, and the post should say so

The roadmap for Inbox is laid out as twelve months, December 2026 to November 2027, and this post was planned as the look back at the end of it. Two things about that need correcting before anything else.

It was not a year. The roadmap's months are themes and targets. The work was done by an AI build session, on one laptop, in far less time than a year, working down a list of 200 tasks.

It was not in the open. The repository is private and has not been published. "In the open" is the intention; whether and when is the owner's decision.

What is true is that it was built as if someone were going to check. That is what this post is about.

## What worked

**A proof per task.** Each of the 200 tasks came with a line saying what would count as done: a test, a file, a recorded run. A task was ticked when the proof existed, not when the code did. Three are still unticked, and the changelog says which and why.

**Promises kept by tests that try to break them.** The wall between accounts is tested by reading every table as two accounts. Then the test adds a table with no rules and checks that it notices. Send-once is tested by pressing Send four times at once, and by abandoning a send half way.

**Writing down what was not done.** Every document about a feature ends with what is not proven. `STATUS.md` has a list of everything that was only ever tested against a stand-in. This was tedious and it was the most useful habit of the build: several real bugs were found while writing an honest sentence about a feature and realising the sentence was not true. A use case said that sensitive subjects get no AI draft. On email they did. The document was right about the intention and wrong about the code, so the code was fixed.

**Letting the checks find things.** The load test found the desk's list taking 2.8 seconds at two thousand tickets. The accessibility walk found that the list's own refresh threw away keyboard focus every five seconds. The audit check refused to pass after example data was removed, because that removal was not on its list of recorded erasures. The test for the job queue found that a draft left through the API was being treated as a satisfaction question. None of these was found by reading the code.

**One door.** One function sends. One function reads opt-outs. One table says who may call what. When a rule lives in one place, a test can hold it.

## What did not work, or has not been tried

**Nobody has used it.** This is the largest gap and no amount of testing closes it. A stand-in model that repeats the article cannot tell you how a real model misbehaves. A fake carrier does not rate-limit you at the worst moment.

**Search is by words.** It will not find "refund" in an article that says "money back", and a question about a helmet finds nothing in an article about "items". A missed answer hands off to a person instead of guessing, which is the safe way to be wrong, but it is still wrong.

**The built-in database.** It makes the demo effortless and is about ten times slower than a Postgres server on the same machine. It took until the tenth month of the plan to make a real server a setting.

**Things written and never run.** The Docker files. The one-click deploy file. They are checked against what the server reads and against the host's schema, and nobody has started them.

**Reviews by the author.** The security review and the accessibility walk were both done by the same session that wrote the code. Each says so at the top. Neither is a substitute for someone else.

**Translations.** The Spanish labels were written by the build session and read by no Spanish speaker.

## What we would tell someone starting the same way

Write the proof before the task. Keep a file of what does not work and make it long. When a document and the code disagree, one of them is a bug; find out which. And put the limits of a measurement next to the measurement, on the same page, in the same size of type.

## What comes next

A person using it. Everything else on the list waits behind that.
