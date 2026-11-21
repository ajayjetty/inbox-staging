# A community group answering its members

**Who this is for.** A tenants' association, a sports club, a food co-op, a parents' group at a school. A handful of volunteers, a shared mailbox everyone is afraid to touch, the same twenty questions every week, and nobody whose job this is.

This is a made-up example. The group and its members are invented.

## The setting

Millrace Allotments (invented) has 140 plot holders and six committee volunteers. Questions arrive at one email address and through a form on the website: when is the water turned on, how do I join the waiting list, who do I tell about a fallen tree, can I keep bees. Two volunteers answer the same question on the same day. One question about a boundary dispute sat for three weeks because everyone thought someone else had it.

## What changes

| The problem | What Inbox does about it | Where |
|---|---|---|
| The same questions, every week | Seven short articles. The website chat answers from them, at any hour, and says "I do not know that yet" for anything else | Knowledge; `docs/writing-articles.md` |
| Two people answering the same email | One list. Opening a ticket shows who else is in it; a reply that would collide is held | `tests/customers-workflow.test.ts` |
| A question nobody picked up | Every ticket is open, waiting on us, or solved, with a name on it or "Unassigned". A reply-time target raises it before it is forgotten | `docs/routing-and-hours.md` |
| A volunteer who is new and unsure | The draft is written for them from the group's own articles. They read it, change it, and send it. Nothing goes without them | The first promise |
| A sensitive message (a dispute, a complaint about a neighbour) | "Always a person" lists those subjects: the AI writes nothing, and it goes to the chair | Setup, Rules for the AI |
| Members who do not want emails | An unsubscribe that works with one click, and a record of it that the desk cannot ignore | `docs/email.md` |
| The committee changes every year | People are added and switched off, each with the lowest role that lets them help; the history stays with the group, not in someone's personal mailbox | People and security |

## What it costs a group like this

The software is free. What is not: somewhere to run it and someone to look after that. For a group this size the built-in database is enough (`docs/perf/README.md` has what was measured). With no model key the stand-in answers by repeating the article it found, which is often all a group needs; a real model is paid by use to its provider, and nothing is sent to one unless a key is set.

Be honest about the person: someone has to start it, back it up and upgrade it (`docs/self-hosting.md`, `docs/upgrading.md`). If no volunteer wants that, this is not the answer yet. There is no hosted version.

## What members should be told

That their messages are kept by the group in its own desk, who can read them (the volunteers on the committee), how long for (set a retention time), and that they can ask for a copy or for deletion: the desk does both (`docs/privacy.md`). A group is as bound by privacy law as a company; the tools help, they do not make the group compliant by themselves.

## A first evening with it

1. `npm run demo` on a laptop, to see it with made-up data.
2. A new account, then "Load this example" with the service desk, to see routing and drafts. Remove the example afterwards.
3. Write the seven articles. Ask the chat each question a member would. Where it says it does not know, write the missing article: the Knowledge page lists those questions.
4. Forward the shared mailbox. Leave sending in catcher mode for a week: approved replies are held, and the committee can see what would have gone.

## Not proven

No group has used it. The Spanish labels aside, the desk is in English. Accessibility was walked by script, not with a screen reader (`docs/accessibility.md`), which matters more for a volunteer group than for most.
