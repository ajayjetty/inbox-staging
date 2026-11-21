# Silence is not a resolution

*Draft. Not published. Product facts are linked in `docs/STATE-OF-THE-ART.md`.*

The fastest-growing way to price customer service software is by the resolution. The AI agent answers; if the customer does not ask for more help, that is a resolution, and the vendor bills for it. Intercom's help pages define a resolution as no further help being requested after the last AI answer. Help Scout's define it as a chat that ends without human help.

Read as a definition of success, that is a strange one. It is satisfied by a customer who got what they needed and left. It is satisfied just as well by a customer who read the answer, decided it was useless, and went to find the phone number.

We are not saying those vendors cannot tell the difference. On the pages we read, we could not find how they do. What we can say is how we count it, and why the difference shows up in the numbers.

## Three counts where others have one

When we built reports for Inbox we split "resolved" into what you can actually observe.

**The customer confirmed it.** Their last message after the answer was a clear thank-you, or they rated the answer four or five out of five.

**The customer went quiet.** You answered. Nothing came back. You do not know.

**The customer came back.** Within a window you choose, seven days by default, they wrote again about a ticket you had marked solved.

And one more tile on the dashboard, deliberately: **answered by the AI alone, then silence.** That is, as near as we can count it, the number that outcome pricing would call resolutions.

## What the split shows

We do not have real customer data to show you, and we will not invent any. Here is what happens in our own test set, where every ticket is made up and the right answer is known.

Nine tickets. A plain "resolved" count, by the silence definition, would report seven: everything that is not open. Split up, it is three confirmed, three gone quiet, one that came back five days later saying it was still broken, and two open. One of the three "quiet" ones is a customer who rated the reply one out of five and never wrote again. By the silence definition that is a resolution too.

That last case is the whole argument in one row. An unhappy customer who gives up is indistinguishable, by silence alone, from a happy one.

## Why it matters more with AI

When a person answers every ticket, "went quiet" mostly means fine. People are good at noticing when they have not answered the question.

An AI agent optimised for resolutions, and billed by them, has the opposite pressure. A confident wrong answer ends more conversations than "I do not know, let me get a person". If the measure is silence, the measure rewards it.

This is why Inbox's chat is built the other way. It may only repeat what the business has published. When no article covers a question it says so and hands over. In our counts that hand-off is not a failure to resolve. It is the system declining to manufacture a silence.

## How to use the counts

Watch "came back" as a share of what you solved, week by week. It is the earliest honest signal you have that answers are getting worse, and it needs no survey.

Treat "went quiet" as unknown. Sample it: pick ten AI answers nobody looked at and mark each right or wrong. Our reports keep the share that was right, by week.

And when a vendor quotes a resolution rate, ask for the three numbers.

## What we have not shown

Our counts are tested on made-up tickets with known outcomes. "Confirmed" depends on a short list of English thank-you phrases, so a satisfied customer who says nothing is counted as quiet, which is the honest place for them. We have not run this on a real desk, and we do not know what the split looks like in the wild. If you run it on yours, we would like to hear the three numbers.
