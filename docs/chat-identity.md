# Telling the chat who a signed-in visitor is

A name or an email typed into a chat is only what the visitor says. Anyone can type anyone's address and ask for "my" order. In the desk, such a chat is marked "email typed by the visitor, not checked".

When the visitor is signed in on **your own site**, your server already knows who they are. It can vouch for them with a short signed token. The desk checks the signature and marks the chat "Signed in as ...". A token that was edited, made with another secret, or has run out is refused, and the message sent with it is not filed.

## Set it up

1. In the desk: **People and security**, "Signed-in visitors on the chat", **Make the secret**. Copy it. It is shown once.
2. Put the secret in your **server's** settings. Never in a web page, a mobile app or a public repository: anyone who has it can pretend to be any of your customers.
3. When your server renders a page for a signed-in customer, make a token and put it on the chat script tag:

```html
<script src="https://your-inbox.example/widget.js" data-chat-key="YOUR-KEY" data-identity="TOKEN" async></script>
```

## Make the token

A token is three parts joined by dots: `v1`, the details as base64url JSON, and an HMAC-SHA256 signature of the first two.

```js
// Node, on your server. No library needed.
import crypto from "node:crypto";

function chatToken(secret, customer) {
  const payload = Buffer.from(JSON.stringify({
    email: customer.email,          // needed
    name: customer.name,            // optional
    id: String(customer.id),        // optional: your own id for them, shown to staff
    exp: Math.floor(Date.now() / 1000) + 3600,   // needed: when it runs out, in seconds. Seven days at most.
  })).toString("base64url");
  const signature = crypto.createHmac("sha256", secret).update("v1." + payload).digest("base64url");
  return "v1." + payload + "." + signature;
}
```

The same in any language: base64url the JSON, HMAC-SHA256 the text `v1.` plus that, base64url the result.

Keep tokens short-lived. An hour is plenty: the page makes a new one each time it loads.

## What changes for a checked visitor

- The desk shows "Signed in as (email)" on the chat, with your id for them if you sent one.
- The chat is tied to the person, not the browser: the same customer on a phone and a laptop sees one conversation.
- That conversation can be read only with a valid token. Its key cannot be supplied by a browser, so it cannot be guessed or copied.
- A name or email the browser sends alongside a token is ignored. The token is what counts.

## What it does not do

- It does not sign anyone in to anything. It only tells the desk who is asking.
- It does not let the chat's AI look up private data. Answers still come only from your published articles.
- It does not stop a customer who is signed in on your site from being impersonated if **your site's** sign-in is broken, or if a token is copied from their browser before it runs out. Short lifetimes limit that.
- Replacing the secret ends every token at once. Do it if the secret may have leaked, and update your server at the same moment.
- The plain chat page (`/c/YOUR-KEY`) does not take a token.

## Proof

`tests/chat-identity.test.ts`: a good token is accepted; twelve kinds of bad token are refused with nothing filed; a checked chat cannot be read by its key; a typed email is not marked as checked; replacing the secret ends old tokens.
