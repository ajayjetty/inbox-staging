# Use case: a repair service answering by text

A consumer-side example. The firm is made up. The setup described here is in `examples/text-desk/`.

## The situation

Three engineers and one person in the office. Customers do not email a plumber; they text. "Can you come Thursday?" "How much is a call-out?" "I need to move my appointment." "There is water coming through the ceiling." The office person is also answering the phone and ordering parts, so texts get answered in batches, and sometimes the same customer is told two different times by two people.

## What changes with the desk

| Before | With Inbox |
|---|---|
| Texts on one person's phone | One list on a screen everyone in the office can see, each ticket with an owner |
| The same four answers typed out all day | A draft from the firm's own article, ready to send or change |
| "Did anyone reply to Mrs Okafor?" | The ticket shows who replied, when, and whether it was delivered |
| Two people answer the same text | The second is told who already replied, before anything goes |
| A reply typed at 10pm wakes the customer | Held until 8am the customer's time, and the desk offers to send it then |
| An urgent text sits among the rest | "leak", "no heat" and the like are marked urgent and go to the least busy person |
| A customer says stop and gets another text a month later | The number is blocked the moment they ask. Only they can lift it |

## A day

**08:05.** Six texts came in overnight. Four have drafts from the booking and price articles. The office person reads each, presses Send. One asks about an area the firm does not cover; the draft says so, from the article.

**09:40.** "We have a leak under the sink." No article covers a leak, so there is no answer to offer, only a holding line. The rule has already marked it urgent and given it to the engineer with the fewest open jobs. He rewrites the line with a time he can actually keep and sends it.

**11:15.** A customer who was texted at 08:10 has not seen it. The ticket says "Not delivered: carrier error". The office person phones instead.

**14:30.** A customer writes "this is a joke, third time I have asked". The suggestion on the ticket says priority high. Nobody sends a price list to this one.

**21:20.** An engineer finishing paperwork answers a text. The desk says it is quiet hours for this customer until 08:00 and offers to send it then. He accepts.

## What the firm must still do itself

- Register its number for business texting with its carrier. Inbox does not do that.
- Tell customers, wherever it collects numbers, that it will text them and how to stop.
- Write articles in the words customers use. When building this example, "How much is a call-out?" matched the cancellation fee as well as the price list, until the price article was changed to begin "How much a visit costs". Word search finds words, not meanings.

## What is missing for this firm

- No booking system. The desk cannot see the diary, so it cannot offer or confirm a time; a person does.
- No phone app. The inbox is a web page that works on a phone-sized screen only roughly.
- No text carrier has been run for real yet. Everything above was exercised with a fake carrier and a local catcher.
- English only for the lists of stop words, upset words and urgent words.
