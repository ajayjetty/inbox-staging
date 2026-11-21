# Writing articles the answerer can use

The answerer may only say what a live article says. So the quality of its answers is the quality of your articles. This guide is short because the rules are few.

## How the answerer reads an article

- It cuts each article into **passages** at blank lines. One passage is one possible answer.
- It finds passages that share words with the customer's question (word stems, so "returning" finds "returns"). With an embeddings server set, it also finds passages that mean the same in other words.
- It answers from the **best single passage**. If no passage covers at least half of the question's meaningful words, it says it does not know and a person is asked.

## Seven rules

1. **One question, one passage.** Put a blank line between facts. "We are open Tuesday to Saturday, 10am to 6pm." is one passage. Do not bury it in a paragraph about the shop's history.
2. **Each passage must make sense alone.** The customer sees the passage, not the article. Write "Frames carry a five year warranty", not "They carry five years".
3. **Use the words your customers use.** If they write "money back" and your article says "refund", add both: "You get your money back (a full refund) within 30 days." The gap list on the Knowledge tab shows you the words people actually used.
4. **Say the "no" as clearly as the "yes".** "We do not ship complete bikes" is a useful answer. Without it the answerer says it does not know, and a person has to say no by hand.
5. **Put every number in.** Days, prices, hours. A real model's answer is checked against the passage: a number that is not in the passage is refused.
6. **Do not write promises you cannot keep.** Whatever an article says can be said to a customer. If a phrase must never be used ("guarantee"), add it under "Never say" on the Setup tab; an answer that uses it is stopped in code.
7. **Keep drafts as drafts.** An imported article arrives as a draft, and a draft is never used. Read it, fix it, then make it live.

## A good article

```text
Title: Returns

You can return an unused item within 30 days with the receipt for a full refund (your money back) to the card you paid with.

Bikes that have been ridden cannot be returned, but they are covered by the warranty.

To return an item, bring it to the shop with the receipt. We do not collect returns from your home.
```

Three passages, three answers. Each stands alone, the numbers are there, and the "no" is written down.

## Finding what to write

- **Questions nobody could answer** (Knowledge tab): grouped, most asked first. Each group is an article waiting to be written. "Write the article" starts one with the question as its title.
- **Write an article from this** (on a ticket): turns the reply a person wrote into a draft article.
- **Answers marked as wrong**: someone on the team pressed "This answer was wrong". Fix the article it came from.
- **`npm run eval`**: scores the answerer on a fixed question set. Copy `docs/eval/questions.json`, write your own questions, and run it after you change articles.

## Topics the AI should leave alone

Some things should always go to a person: complaints, injuries, anything legal or medical. List those words under "Always a person" on the Setup tab. A message that mentions one gets "A person on the team will reply to this here" and no AI answer, even if an article covers it.

## What it cannot do yet

It does not combine two passages into one answer, it reads English only, and word search will miss a question phrased in words your articles do not use. See `KNOWN_ISSUES.md`.

## Your own words

Search is by words. If your article says "item" and a customer asks about a "helmet", the article is not found, and the chat says it does not know. Two ways to fix that:

1. Write the article in the words customers use. This is the better fix when one article is about one thing.
2. Tell the desk which words mean the same to you: Knowledge, "Your own words", one line for each set, with commas (`item, helmet, lock, light`; `refund, money back`). This is the fix when one article covers many things by a general name.

The list changes what is found, never what is said: the answer is still the article's own text. One word found only through the list is not enough to answer on, so "tell me about helmets" does not get the returns policy.

The Knowledge page lists the questions nobody could answer. Each is either a missing article or a missing line here.

