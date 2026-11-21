# Why nothing leaves our desk without a yes

*Draft. Not published. Every product fact below is linked in `docs/STATE-OF-THE-ART.md`.*

The leading customer service products now sell an AI agent that answers customers and sends by itself. Several of them charge for it by the outcome. Intercom's help pages price a resolution at 0.99 dollars and define it this way: no further help is asked for after the last AI answer. Help Scout's pages price one at 0.75 dollars and define it as a chat that ends without human help.

Read those definitions again. A resolution is, mostly, silence.

Silence is what a satisfied customer sounds like. It is also what a customer sounds like who gave up. We could not find, on the pages we read, how the two are told apart. That is not an accusation. It is a gap in what is public, and it is the reason we built Inbox the other way round.

## The other way round

In Inbox the model drafts and a person sends. An email or a text to a customer goes through one door in the code, and the door refuses anything without a recorded yes from a signed-in person, for exactly the words being sent. If the yes is missing, nothing goes. If the words changed after the yes, nothing goes. That is not a setting. There is a test in the repository that fails if any other file tries to call a mail or text carrier.

Two more rules live at the same door.

**The same message cannot go twice.** Before a message is handed to a carrier, a claim is written to the database under a key made from the account, the channel, the person, the words and the customer message being answered. The key is unique. Four clicks at the same moment send one message. If the carrier never answers, the message is held rather than tried again, because "maybe sent" must not become "sent twice".

**Stop means stop.** A stop word or a plain request to stop is recorded when it arrives. The door reads the opt-out list before every send. If that read fails, the door does not assume nobody has opted out. It sends nothing.

## What this costs

It costs speed. A desk where a person presses Send will answer more slowly at 3am than one that sends by itself. We think that is the right trade for a team that answers for what it says: a clinic's front office, a firm with regulators, a shop whose owner signs every promise. For them the question is not how many conversations ended in silence. It is whether anything went out that should not have.

It does not cost the help. The model still reads the knowledge base, still writes the draft, still says which article the draft came from. The person's job becomes reading and deciding, which takes seconds when the draft is right.

## The honest exception

The website chat does answer visitors directly. It may only repeat what the business has published in a live article, and it says "I do not know, a person will reply" otherwise. Publishing the article is the yes. A team that wants to approve every chat answer too can switch that on per account.

## What we have not proven

Inbox has not been run against a real model or a real carrier yet, and nobody outside the build has hand-tested it. The tests run with a stand-in model and a local catcher. We list this in `KNOWN_ISSUES.md` rather than leave it for you to find.

The code is MIT. The door is in `src/server/sendDoor.ts`. Read it before you believe us.
