# Use case: a clinic's front office

An enterprise-side example in a careful setting. The clinic is made up. **Inbox gives no clinical advice and is not a medical device. It has not been assessed against any health privacy law.** Read the limits at the end before considering it for real patient messages.

## The situation

A clinic's front office answers the same administrative questions all day: opening hours, where to park, how to book or move an appointment, what to bring, how to get a copy of an invoice. The questions arrive by website chat, email and text. Mixed in with them are messages that are not administrative at all: symptoms, test results, medication. Those must reach a person, quickly, and must never be answered by software.

## How the desk is set up

**Articles** cover administration only: hours, location and parking, booking and cancelling, what to bring, invoices and receipts, how to request records. No article says anything clinical. The answerer can only repeat a live article, so it has nothing clinical to say.

**"Always a person"** (Setup tab) lists the words that mark a message as not administrative. For example: pain, symptom, bleeding, medication, dose, prescription, result, diagnosis, emergency, pregnant, allergy, urgent. A chat message that mentions one gets "A person on the team will reply to this here" and no AI answer, even if an article happens to share a word with it. This list is the clinic's to write and to own.

**Website chat mode** is set to "every chat answer waits for a person's yes" for the first weeks. Staff approve each answer and press "This answer was wrong" when one is. Only later, if ever, does the chat answer from live articles by itself.

**"Never say"** lists what the front office must not promise: "the doctor will call you", "you do not need to come in", "it is nothing to worry about".

**Routing** sends messages with invoice words to the billing desk and everything else to reception, and marks any message that hit the "always a person" words as urgent with its own tag, so it stands out in the list.

**Hours and targets** are set so that a waiting message raises an alert before it is late, and an unanswered one goes up in priority.

## What the promises mean here

| Promise | Why it matters in a clinic |
|---|---|
| Nothing goes by email or text without a person's yes | No software-written message reaches a patient unread |
| The same message cannot go twice | A patient is not told twice to come in, or sent two different times |
| Opt-outs are respected | A patient who says stop is not texted again |
| The wall between accounts | A group running several clinics on one install keeps each clinic's messages apart |
| The audit trail | Who approved which message, and when, is on record |
| Internal notes cannot be sent | A note for colleagues never reaches the patient by mistake |

## An honest list of what is missing for this setting

- **No assessment against health privacy law has been done,** and no agreement of the kind such laws require with a model vendor is part of this project. With a hosted model, message text leaves your servers. A local model keeps it in house (see `.env.example`), and that path has only been run against a fake server.
- **No hiding of personal details before text goes to a model** (roadmap, August).
- **No encryption at rest beyond what your disk provides, no single sign-on, no roles, no two-step sign-in** (August).
- **No retention rules and no delete-a-person tool yet** (August).
- **The "always a person" list is a word list.** A message that describes a symptom without using a listed word will not be caught by it. The fallback is that the answerer can only repeat administrative articles, and says it does not know otherwise. That is a strong fallback, not a guarantee.
- **The "sounds upset" check is a short list of English phrases.**
- **No link to an appointment system.** The desk cannot book, move or look up an appointment.
- Nobody has run Inbox against a real model or a real carrier, and no clinic has used it.

Treat this page as a design for a pilot on made-up messages, to be reviewed by the people who carry the clinic's compliance duties.
