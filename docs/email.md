# Connecting your email and staying out of spam

Two ways to get customer email into Inbox, how replies go out, and what you must set up at your domain so they arrive. This guide links to the rules it relies on. It is not legal advice.

![An email ticket: the customer's mail with its copy and file, a draft, and the copy, attach and send-at controls](img/email.jpg)

## Way 1: forward your support address

Every account has a signed forwarding address on the Setup tab. It looks like `harbor-bikes.1.229610de66@in.example.com`. The last part is a signature tied to your account, so nobody can post mail into your desk by guessing a number.

A forwarder (a small program or a mail service's "inbound" feature) posts each mail to `/api/inbound/email` as JSON, signed with your install's secret. `examples/forwarding/` has a working forwarder in about 40 lines and the exact format.

Inbox does not yet ship ready-made adapters for particular mail services. That is listed in `KNOWN_ISSUES.md`.

## Way 2: connect the mailbox itself

On the Setup tab, "Connect a mailbox": the address, the IMAP server (incoming), the SMTP server (outgoing), the user name and the password. Inbox then:

- checks the mailbox every two minutes and files what is new. Mail is left on the server; Inbox only remembers how far it has read;
- sends approved replies through the same mailbox, so they come from your real address.

The password is stored encrypted with a key made from `INBOX_SECRET`, and is never shown again. If you lose `INBOX_SECRET`, save the mailbox again with its password.

Many mail providers want an "app password" for this, not your normal one. Some only allow sign-in through their own consent screen (OAuth); Inbox does not support that yet.

## What happens to a mail that arrives

1. **Automatic mail gets no draft.** Out-of-office replies, bulk mail, mailing lists, no-reply senders, delivery reports, our own mail coming back, and a burst of mails from one sender in a few minutes are filed with the reason and left alone.
2. **A delivery failure report marks the address.** A permanent failure ("no such user") stops later sends to that address until someone clears it on the customer. A temporary one is ignored.
3. **It is threaded.** A reply that names one of our mails in its headers joins that ticket. Otherwise the same sender and the same subject (ignoring "Re:" and "Fwd:") join an open ticket. A mail with no subject joins the sender's latest ticket. Anything else is a new ticket.
4. **Quoted text and signatures are set aside.** The ticket shows the customer's own words; "Show quoted text" shows the rest. The draft answers the new words only.
5. **HTML is cleaned.** The plain words are shown. "Show with formatting" shows a cleaned copy in a sealed frame: no scripts, no forms, no remote pictures (so no tracking pixels).
6. **Files are checked.** Programs, scripts and macro documents are refused and named on the message. Others are kept, up to 10 files of 10 MB each, and are only ever handed over as a download.
7. **A draft is written and waits.**

## What happens when you press Send

- Your signature (Setup tab) is added to the reply **before** your yes is recorded, so what you approved is what goes.
- Whoever the customer copied is copied, unless you untick them. You cannot copy someone the customer did not put on the conversation.
- A copy to someone who has opted out or bounced is left off, and you are told.
- The mail carries thread headers so the customer's mail program keeps the conversation together, and a mark that stops two desks answering each other for ever.
- If the account has an undo window, or you chose "Send at", the reply waits. It is still checked against opt-outs when its time comes.

**Real sending is off by default.** Until `INBOX_LIVE_SEND=yes` is set, every approved mail goes to the Sent tab and nothing leaves the machine.

## Staying out of spam

Mail providers judge your **domain**, not this software. Three records at your domain's DNS decide whether your replies arrive. Your mail provider's help pages give the exact values.

| Record | What it says | Why it matters |
|---|---|---|
| SPF | Which servers may send mail for your domain | Mail from a server not on the list looks forged |
| DKIM | A signature your mail server adds to each mail | Proves the mail was not changed on the way and came from you |
| DMARC | What a receiver should do when SPF and DKIM fail, and where to send reports | Required by large providers for anyone sending in volume |

Google's rules for senders: [Email sender guidelines](https://support.google.com/a/answer/81126) and its [FAQ](https://support.google.com/a/answer/14229414). In short, as those pages put it: authenticate your mail, keep reported spam under 0.3 percent, and if you send more than 5,000 messages a day, support one-click unsubscribe on marketing and subscribed mail and honour requests within 48 hours. Replies to a customer's own question are transactional and are not what those volume rules are aimed at, but the same records still decide whether they arrive.

What Inbox does on its side:

- **One-click unsubscribe on every mail.** Each outgoing mail has `List-Unsubscribe` and `List-Unsubscribe-Post: List-Unsubscribe=One-Click` headers ([RFC 8058](https://www.rfc-editor.org/rfc/rfc8058)). One POST opts that address out at once. The link is signed and does not contain the address in readable form.
- **"Unsubscribe" as a reply** opts the sender out too.
- **A spam complaint** reported by your mail service is treated as a request to stop.
- **Bounced addresses are not mailed again** until cleared.
- **No bulk path.** One reply goes to one person. Inbox cannot send a campaign.

What Inbox does not do: it does not sign mail with DKIM itself (your mail server does), it does not check your DNS records for you, and it does not warm up a new domain.

## The acknowledgement

One mail can go without a press of Send: a fixed "we got your message" for a new email ticket. It goes only if a person has approved its exact words on the Setup tab. Change the words and the approval is cleared. It is never sent to automatic mail or to someone who opted out, and it never promises a reply time unless you wrote one, so do not write one you cannot keep.

## Not proven

The IMAP and SMTP paths are tested against local test mail servers on the build machine, with no encryption. They have not been run against a real mail provider. See `KNOWN_ISSUES.md`.
