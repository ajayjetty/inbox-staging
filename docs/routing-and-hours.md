# Routing and hours

How a message finds the right person, and how the desk keeps time. Everything here is set on the **Setup** tab.

![A routed ticket: team, owner, tag, a suggestion waiting, and the first reply target](img/routed.jpg)

## Teams

A team is a named group of people on your account, with a way of giving out tickets:

| Method | What happens when a ticket reaches the team |
|---|---|
| Nobody is assigned automatically | The ticket sits in the team's list until someone takes it |
| In turn | Each new ticket goes to the next member, round and round |
| To the least busy person | The ticket goes to the member with the fewest tickets that are not solved or closed |

## Routing rules

Rules are read in order, on every customer message. A rule has a **when** and a **then**.

**When** (all the conditions you set must hold):

- the channel is website chat, email or text;
- the message is about one of a list of subjects you name. The model reads each message and says which apply, so a customer need not use your words. With no model, or when a message cannot be read, rules stop at the first one that names subjects and a person routes the ticket, so a catch-all does not take it;
- the ticket has a tag;
- the customer's email is at a domain;
- the customer's name contains some text.

A rule with no condition matches everything. Put one last, as the rule for everything else.

**Then** (any of):

- send the ticket to a team;
- give it to a person;
- add a tag;
- raise the priority.

Three things a rule never does: take a ticket from the team or person that already has it, lower a priority, or touch a junk ticket.

## "Why did it land here?"

Every rule that did something is written to the ticket's rule log, with the reason in words: *Money words go to Billing: because the message is about "invoice", it added the tag billing and sent it to the team Billing.* A move made by hand is logged with who made it. Open "Why it landed here" on a ticket.

## Hours

Set your time zone, the hours you are open each day, and your holidays. A day with no times is closed. If you set no times at all, every hour counts as open.

Hours are used for three things: targets, escalation, and the line a website visitor sees when you are closed. The clock changes for daylight saving are handled; a tested example is in `tests/hours.test.ts`.

## Targets

| Target | Counts from | Met when |
|---|---|---|
| First reply | The customer's first message | A person replies |
| Resolve | The customer's first message | The ticket is solved or closed |

Targets count **business minutes only**. A ticket that arrives an hour before closing on Friday with a two hour target is due an hour after opening on Monday.

A ticket shows "Target close" when 80 percent of the time is used (you can change the share) and "Target missed" after that. Staff get one alert for each. The customer is told nothing.

## Escalation

If a customer's message has had no reply from a person for the number of business minutes you set, the ticket goes up one priority and staff are alerted. It happens once per customer message and stops at Urgent.

## When the AI steps back

On the website chat the AI hands a conversation to a person when:

- no article covers the question;
- the visitor asks for a person;
- the model reads the visitor as upset;
- the message mentions a topic on your "Always a person" list;
- the AI's answer did not pass the checks.

The visitor is told a person will reply. If you are closed, the line names when you open next ("We are closed right now and open again on Monday at 09:00"). It never promises a reply time, because the desk cannot know one.

The person who picks it up sees a box on the ticket: why it was handed over, a short summary, what the visitor asked, how they can be reached, and which articles were looked at.

## Suggestions

When a message arrives, the desk may suggest a tag, a priority or a team. Nothing is applied until someone presses Accept. With no model set, suggestions come from plain signs: the article the question matched, whether the customer sounds upset, and a team whose name the message mentions.

## The satisfaction question

If switched on, solving an email or text ticket prepares a question as a draft: "How did we do? Reply with a number from 1 to 5." It goes only when a person presses Send, and it is refused for anyone who has opted out. A reply that is just a number is recorded and the ticket stays solved.

## A worked setup

`examples/two-teams/` has a complete setup file for a Billing team and a Technical team, with a test.

## What is missing

No rules based on time of day, language or custom fields. No skills. No reply-time target for the second and later replies. No report of targets met and missed over time (July). See `KNOWN_ISSUES.md`.
