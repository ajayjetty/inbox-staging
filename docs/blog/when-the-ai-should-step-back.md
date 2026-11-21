# When the AI should step back

*Draft. Not published.*

Most writing about AI in customer service is about what the AI can answer. The more useful question for a team that answers for its words is the other one: when should it stop?

In Inbox the website chat is allowed to answer a visitor only by repeating what the business has published. That already removes most of the risk. But a correct answer can still be the wrong thing to say. Here are the five cases where our chat steps back and hands the conversation to a person, and why each exists.

## 1. It does not know

No article covers the question. The chat says so: "I do not know that yet, and I will not guess. A person on the team will reply here." This is the common case and the least interesting one. What matters is what happens next: the question goes on a list, grouped with the other visitors who asked the same thing, and the list is ordered by how often. The gap becomes an article, and the next visitor gets an answer.

## 2. The visitor asks for a person

"Can I talk to a real person?" should end the conversation with the software, at once and for the rest of that chat. Not one more helpful suggestion, not "before I connect you". The chat says a person has been asked and then stays quiet, even if the visitor's next message is one it could answer.

## 3. The visitor is upset

Someone writes: "This is ridiculous. Can I return it or not?" There is a returns article. It answers the question exactly. Sending it is still wrong, because the person is not asking for a policy. They are telling you something went badly.

We check for this before looking for an answer: plain words of anger or complaint, and shouting. If it matches, the visitor gets an apology and a person, never an article. The check is a short list of English phrases, and it will miss things. A miss is not a disaster, because the message still lands in the inbox and the chat still cannot say anything unsupported. A false alarm costs a person a minute. We chose to err that way.

## 4. The topic belongs to people

Every business has subjects software should not touch: complaints, injuries, anything legal, anything medical. The business lists the words. A message that mentions one goes to a person even when an article covers it. This rule is checked in code. It is not a line in a prompt asking a model to be careful.

## 5. The answer did not pass the checks

With a real model writing the words, each sentence of its answer is compared with the article it was given. An added claim, or a number that is not in the article, and the answer is thrown away. So is an answer that uses a phrase the business has banned. The visitor sees "I do not know", and the refusal is on record for the team.

## Stepping back properly

Handing over is not the same as dropping. Three things make it work.

**Say what is true about when.** If the desk is closed, the chat says when it opens: "We are closed right now and open again on Monday at 09:00." It never says "we will reply within the hour". The software cannot know that, and a promise it cannot keep is worse than none.

**Give the person what was gathered.** The ticket shows why the chat stepped back, a short summary, the question, how the visitor can be reached, and which articles were looked at. The customer should not have to say it all again.

**Stay out of the way.** Once a person takes a chat, the AI does not answer in it until it is handed back.

## What we have not shown

All of this is tested with a stand-in model and a fake model server. We have not run it with real customers, and we do not know how often each case comes up on a real desk. The lists of phrases are short and English only. We would rather tell you that than have you find it.
