# Why did the AI say it did not know?

The website chat answers only from your own live articles. When it cannot, it says "I do not know that yet, and I will not guess", and a person replies. That is the design: a missed answer costs a person a minute; a wrong answer costs a customer's trust.

But a miss you did not expect is worth understanding. There are six reasons, and the desk will tell you which one.

## Ask it yourself

**Knowledge**, "Try a question". Type what the customer asked. It shows what the chat would say right now, the article it would use, and its working: the words it searched by, the passages it found, each one's score, and which of the question's words each passage has nothing for. Nothing is filed and nobody is written to.

## The six reasons

| What "Try a question" says | What it means | What to do |
|---|---|---|
| "No live article has any of these words" | Nothing you have published shares a word with the question | Write the article. Or, if you have it under another name, add a line to "Your own words" |
| "The closest is ..., but it does not cover enough of the question: it has nothing for ..." | An article is near, but a word that matters in the question is not in it. A short question must match on every word that names something | If that article is the answer, say it in the customer's words, or add a line to "Your own words" (`item, helmet`). If it is not the answer, the chat was right to hold back |
| "This mentions ..., which is on your 'always a person' list" | You told the desk never to let the AI answer that subject | Nothing, unless the list is wrong (Setup, Rules for the AI) |
| "This asks for a person" | The visitor asked for a human. The AI steps back | Nothing |
| "... was found, but the answer was not let through" | A real model wrote something the article does not say, used a phrase you banned, added a number, or said the opposite of the article. The check stopped it | Read the reason given. Often the article is ambiguous: make it say one thing plainly |
| "... was found, but the model said it did not know from it" | The article was found by its words but does not actually answer the question | Add the answer to the article |

A seventh, which "Try a question" cannot see: the article is a **draft**. Only live articles are used.

## Why a short question is strict

"Do you ship bikes?" has two words that name something: ship, bikes. If the search answered on one shared word, every question with "bike" in it would get whatever passage came first. So a question of two such words must match on both. Words that ask but name nothing ("get", "need", "know", "please") are left out before counting, so "Can I get a refund?" is judged on "refund".

## Why your own word list is not magic

A line such as `item, helmet, lock` tells the search that, to you, these mean the same. It changes what is found, never what is said: the answer is still the article's own text. And one word found only through the list is not enough to answer on, so "tell me about helmets" does not get your returns policy just because a helmet is an item.

## The list the desk keeps for you

**Knowledge**, "Questions nobody could answer" collects every question the chat handed to a person because it did not know, with how often it was asked. Each one is a missing article, a missing line in "Your own words", or the chat being rightly careful. Working down that list once a week is the best use of ten minutes on the whole desk.

## What this cannot tell you

How a real model will phrase things, or how often it will be stopped by the check: none has been tried (`STATUS.md`). And search is by words, tuned for English (`KNOWN_ISSUES.md` item 8).
