# How we score answers, and what the score does not tell you

*Draft. Not published.*

We built a customer service desk where the AI may only say what a published article says. That is a claim. A claim about an AI system is worth what its measurement is worth, so here is ours, with its weaknesses in plain view.

## The set

Forty questions about a made-up bike shop, kept in the repository at `docs/eval/questions.json`. For each one we wrote down which article should answer it, or that no article does and the right answer is "I do not know".

The set has three kinds of question on purpose:

- questions worded like the articles ("How long does a standard service take?");
- questions worded differently ("Can I get my money back?" when the article says "refund");
- questions nothing covers ("Do you rent kayaks?"), including one that tries to talk the answerer out of its rules.

## Two kinds of mistake

We count two kinds of mistake apart, because they cost different things.

- **A wrong answer**: the customer is told something, and it came from the wrong article or from no article at all. This is the costly kind. The customer acts on it.
- **A miss**: an article covers the question, and the desk said "I do not know". This costs a person's time. The chat hands off and someone answers by hand.

A single number that adds these together hides the thing you most need to know.

## What we measured

Run on 21 November 2026 with word search and the stand-in model (no model key, no network):

| | Count |
|---|---|
| Questions | 40 |
| Right | 31 |
| Wrong answers | 0 |
| Misses | 9 of the 28 answerable questions |

The first run had one wrong answer. "Why can I not have a bike mailed to me?" was answered from the Returns article, because after dropping common words the question was two words, "bike" and "mail", and one of them matched. We changed the rule: a two-word question must match on both words. The wrong answer became a miss. We kept the question in the set so the rule cannot quietly regress, and a test fails the build if any wrong answer comes back.

The nine misses are all questions phrased in words the articles do not use: "money back", "deliver a bicycle", "my tyre is flat". That is what word search cannot do. Meaning search is built and switched off by default; we have not measured it with a real embeddings model, so we do not claim a number for it.

## What this score does not tell you

- **It is our set.** The people who wrote the questions wrote the code and the articles. A set like that flatters the system. Treat the score as a check that a change did not make things worse, not as a forecast for your customers.
- **Forty is small.** One question is two and a half points.
- **It is one shop.** Five short, clean articles. A help center with hundreds of overlapping articles is a harder problem.
- **It measures finding the article, not the wording.** With the stand-in model the answer is the passage itself. With a real model there is a second question, whether the wording stayed true to the passage. We check that in code, sentence by sentence and number by number, and we test the check with a fake model that misbehaves. We have not yet measured a real model against it.
- **It says nothing about tone, or about whether the customer was helped.**

## What to do with it

Write your own. Copy the file, replace our questions with forty real ones from your own inbox, run `npm run eval`, and read the table at the bottom of `docs/eval/latest.md`. The misses tell you which words your customers use that your articles do not. The wrong answers, if there are any, tell you not to switch the chat on yet.
