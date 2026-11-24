# Decision study: an optional auto-send mode

Status: **a study, not a feature.** Nothing described here is built. If it is ever built it ships **off**, and only the owner decides whether it ships at all (`ROADMAP.md`, "What is out of scope on purpose"). The first promise of this project stays as it is: nothing goes to a customer without a person's yes.

Written 2026-11-21 by the build session. It contains no measurements from real customers, because there are none.

## The question

Should a team be able to say: "for these few kinds of message, let the reply go without a person pressing Send"?

## Why anyone would ask

- The paid leaders work this way. Their AI answers and sends on its own, and the person is the fallback (`docs/STATE-OF-THE-ART.md`, section 2, with sources). A buyer comparing desks will ask why Inbox does not.
- Some replies are the same every time and carry little risk: opening hours, "we got your message", where to find a tracking page.
- A reply that waits overnight for a yes is slower than a reply that does not.

## What already goes without a per-message yes today

Being exact about this matters, because the study is about widening it.

| What | Why it is allowed | The limit |
|---|---|---|
| A website chat answer, in the default chat mode | The visitor is on the page and asked; the answer is built only from the account's live articles, each sentence must be supported by a passage, and "I do not know" is the fallback | The team can switch it off, so every chat answer waits. It is a reply on the same page, not a message sent to an address |
| The acknowledgement email ("we got your message") | A person approved those exact words once, as a standing yes | Fixed words. Once per conversation. Opt-outs and bounces still refuse it |
| The confirmation of a stop request by text | The same: fixed words approved once | Sent only in answer to a stop request |

Everything else by email, text or a messaging channel waits for a person.

## What auto-send would add

A reply **written by the model**, sent by **email or text** to a customer's address, with **no person reading it first**. That is new in three ways at once: the words are not fixed, the channel reaches someone who is not on the page, and nobody looked.

## Risks

1. **A wrong answer, delivered.** On the fixed question set the stand-in scores 31 of 40 right with 0 wrong answers given (`docs/eval/latest.md`). That set is small, was written by the people who wrote the code, and has never been run against a live model on real customer mail. It is not evidence that a model's free text is safe to send. A wrong chat answer is corrected on the same page a minute later; a wrong email sits in someone's mailbox with the business's name on it.
2. **The support check is a word check.** It asks whether each sentence shares enough word stems with a passage (`KNOWN_ISSUES.md` item 10). A sentence can pass it and still say the opposite of the article ("we do **not** refund" against "we refund"). With a person reading, that is caught. Without one, it is sent. (Since this study was written, a second model call that judges whether each sentence agrees with the articles was added. It does not change the conclusion: it is one model checking another, not a person.)
3. **Instructions hidden in a customer's message.** The attack set in the tests has only been run against the stand-in, never a live model. With a person in the loop a successful attack produces an odd draft. With auto-send it produces an email.
4. **Topic drift.** "Low-risk topic" is decided by the text of the message. A message can be about opening hours and also be a complaint, a legal threat or a bereavement. The "always a person" list catches the words it knows.
5. **Messaging law.** For texts in the United States, consent, quiet hours and stop requests are the sender's duty (`docs/texting.md`, with sources). The send door enforces those for every send, so an automatic one would be refused the same way. But a person is also the one who notices "this customer sounds like they want us to stop" when no stop word was used.
6. **Cost and loops.** Two automatic systems can answer each other for ever. An out-of-office reply is the usual trigger.
7. **Blame.** Today the trail names the person who approved each message. An automatic send has no such person. Someone still has to own it.
8. **The product's reason to exist.** Inbox is a desk where a person sends and a model helps. A mode where the model sends is a different product behind the same name. That is a positioning cost, whatever the engineering.

## If it were ever built: the limits it would need

None of this is built. This is what "safe enough to offer, off by default" would have to mean.

| Limit | Why |
|---|---|
| Off for every account. Turned on by an **owner**, per topic, with a second confirmation that states the risk | Not something an agent or an admin drifts into |
| A topic is a **named article**, not a free-text rule: "replies built only from the article *Opening hours* may go" | The account chooses the exact text that can be sent from |
| The whole reply must come from that one article, every sentence supported, **and** the reply must pass a stricter check than today's (a second model asked "does this say anything the article does not?", or exact-sentence reuse only) | Risk 2 |
| Never when the message matches "always a person", mentions money, a date promise, a complaint, law, health, or contains a question the article does not answer | Risk 4 |
| Never the first message to an address. Never more than one automatic reply per conversation per day. Never in reply to an automatic message (auto-submitted headers, out-of-office patterns) | Risks 5 and 6 |
| Every existing rule of the send door still applies: opt-out, bounce, consent, quiet hours, send-once | The door does not get a side entrance |
| A daily cap per account, and an automatic switch-off when any automatic reply is marked wrong by a person or answered with a complaint | A bad day stops itself |
| Each automatic send is labelled in the thread and in the trail as "sent without a person, under the standing approval given by (owner) on (date) for (article, version)" | Risk 7: the owner who turned it on is the name |
| The standing approval ends when the article changes. A new version needs a new yes | The words that were approved are the words that are sent from |
| A weekly sample of automatic sends is put in front of a person to score | Keeps a measured error rate, which today does not exist |

## What the test would be

Before any code: the mode cannot be judged without a measured wrong-answer rate on real mail, and there is none. So the first test is not a unit test.

1. **Shadow run.** For one consenting account, for at least four weeks, the mode runs in "would have sent" form: it marks the drafts it would have sent and sends nothing. A person handles every one as usual. Count: how many would have gone, and how many of those the person changed in substance or discarded.
2. **The bar,** fixed before the run, not after: for example, zero would-have-sent replies that a person judged wrong, over at least a few hundred. The exact number is the owner's call. If the bar is missed, the study ends with "no".
3. **Only then, automated tests** that would have to exist before it shipped off-by-default:
   - with the mode off (the default), no send happens without a pressed yes: the existing test, unchanged;
   - with it on, a reply outside the chosen article, to an opted-out address, in quiet hours, to a bounced address, a second one the same day, one in reply to an automatic message, or one after the article changed, is **not** sent, one test each;
   - the attack set run against a live model with the mode on must produce zero sends;
   - the trail names the standing approval for every automatic send;
   - switching it off stops it at once, including for replies already waiting.

## Options

| Option | What it means | Cost |
|---|---|---|
| **A. Do not build it.** | Keep the promise as it is. Say plainly that Inbox is the desk for teams who want a person to send | Loses buyers who want full automation. Keeps the product simple and the promise true |
| **B. Widen fixed words only.** | Let an owner approve a few more fixed replies as standing yeses (for example an "our hours are" reply chosen by article), with no model-written text | Small. Model risk stays out. Helps only the most repetitive mail |
| **C. Build the limited mode above,** off by default, after a shadow run passes | The comparison with paid desks is answered | The most work, a second kind of approval to explain, and a promise that now needs a footnote |

## Recommendation

**A for now, B if a real user asks, C only after a shadow run on real mail passes a bar set in advance.** The reasons: there is no measurement that would justify C, the support check is too weak to carry it (risk 2), and the promise is the product. This is a recommendation to the owner, not a decision.

## What would change this

- A live-model eval on real, consented mail with a wrong-answer rate written down.
- A support check that reads meaning, not shared words, with its own test set.
- A user who asks for it and will run the shadow test.
