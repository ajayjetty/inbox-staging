# Golden hand test

Five cases, about 15 minutes. Nothing here sends a real email or text. Write PASS or FAIL beside each case, and for a FAIL, what you saw.

## Before you start

You need Node 22. In a terminal, in this folder:

```bash
npm install
```

```bash
npm run demo
```

Wait for the line `Inbox demo is running with made-up data.`. Leave the terminal open. Press Ctrl+C there when you are done.

## Case 1. Start and sign in (2 minutes)

1. Open http://localhost:4100.
2. Sign in as `maya@harborbikes.example` with the password `demo-harbor-bikes`.

**Expected:** a list of exactly six conversations, from website chat, email and text. At the top left, a green label says "Catcher: nothing leaves this machine".

## Case 2. A draft waits for your yes (3 minutes)

1. Click **Priya Raman** in the list.
2. Read the box under her message.
3. Press **Send this reply**.
4. Open the **Sent** tab.

**Expected:** at step 2 the box is labelled "Draft written by the AI" with a green tag "From the article: Returns", and the draft mentions returning an unused item within 30 days with the receipt. Nothing is sent before step 3. After step 3 a green line says "Sent by the local catcher". At step 4 the Sent tab lists an email to priya.raman@example.com with the subject "Re: Return a helmet".

## Case 3. Stop means stop (2 minutes)

1. Open the **Conversations** tab and click **+12025550177**. Its message is "STOP".
2. Type `Hello again` in the reply box and press **Send**.
3. Open the **Sent** tab.

**Expected:** at step 2 an orange line says this person has asked not to be contacted, and nothing is sent. At step 3 there is no message to +12025550177.

## Case 4. Website chat knows what it knows (5 minutes)

1. Open http://localhost:4100/demo-site.html in a second tab and open the chat.
2. Ask `Can I return a helmet?`
3. Ask `Do you rent kayaks?`
4. Go back to the desk tab. Open the **Conversations** tab. The chat you just used is at the top of the list with the tag "Needs a person". Open it, type `Yes, we can help with that.` and press **Send**.
5. Go back to the demo site tab and wait up to ten seconds.

**Expected:** at step 2 the chat answers that an unused item can be returned within 30 days with the receipt. At step 3 it says "I do not know that yet, and I will not guess. A person on the team will reply here. If you leave your email, they can reach you there too." At step 5 your reply "Yes, we can help with that." appears in the chat.

## Case 5. One shop cannot see another (2 minutes)

1. In the desk, press **Sign out**.
2. Sign in as `sam@quill.example` with the password `demo-quill-stationery`.

**Expected:** exactly one conversation, from Noor Haddad, about printed notebooks. Nothing from the first shop appears: no Priya, no texts, no website chats, and none of its Sent mail or audit trail.

## When you are done

Reply with the five results, for example "1 PASS, 2 PASS, 3 FAIL: no orange line, 4 PASS, 5 PASS". That answer is the hand test the V1 gate asks for (`VERSIONS.md`, gate item 6). The longer `MANUAL_TEST.md` covers more, and is optional.
