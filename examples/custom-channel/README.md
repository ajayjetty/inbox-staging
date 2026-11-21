# Example: your own channel in one file

`postbox-channel.mjs` adds a messaging channel to Inbox in 74 lines, comments included. "Postbox" is a made-up service; the file shows the four things any channel needs and nothing else:

1. **verify**: did this request really come from the service?
2. **parse**: what messages and delivery reports does it carry?
3. **send**: hand one message to the service.
4. **answer**: what to say back to the service (never to the customer).

Everything else comes with Inbox and cannot be skipped by a plug-in: one list with every other channel, drafted replies, the yes before anything is sent, send-once, opt-outs ("stop" works on your channel without you writing a line), the record of agreement, the reply window, delivery marks and the audit trail.

## Run it

```bash
INBOX_PLUGINS=examples/custom-channel/postbox-channel.mjs POSTBOX_SECRET=a-long-shared-secret npm start
```

The start-up lines say `Plug-ins  postbox (from ...)`. In the desk, under **Setup**, set your handle as the line for Postbox. Point the service at `/api/inbound/channel/postbox` on your install.

With no `POSTBOX_TOKEN`, or without `INBOX_LIVE_SEND=yes`, approved replies go to the local catcher and nothing leaves the machine.

## Make it yours

Copy the file, change `name` and `label`, and rewrite the four functions for your service: how it signs requests, what its JSON looks like, how it takes a message. Keep `verify` strict. A channel that accepts unsigned requests lets anyone write to your desk as any customer.

A plug-in runs inside the server with the server's powers. Only load files you wrote or read.

## Proof

`tests/example-custom-channel.test.ts` loads this file the way the server does and checks: it is under 100 lines; a signed message becomes a conversation with a draft; an unsigned or wrongly signed one is refused; nothing is sent without a yes; with live keys an approved reply reaches a fake Postbox server once, even when Send is pressed four times; a "stop" is honoured; a delivery report marks the message; and a reply after the 48-hour window is refused. It has never talked to a real service, because Postbox is not one.
