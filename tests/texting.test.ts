import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { boot, type Booted } from "./helper";

let t: Booted;
let calls: Array<{ to: string; body: string }> = [];
beforeAll(async () => {
  t = await boot();
  (await import("../src/server/carriers")).setCarrierForTests({ name: "fake", async send(m) { calls.push({ to: m.to, body: m.body }); return { ok: true, id: `fake-${calls.length}` }; } });
});
afterAll(async () => { (await import("../src/server/carriers")).setCarrierForTests(null); await t.stop(); });

const post = (path: string, body: unknown, cookie = t.cookieA) => t.call(cookie, path, body).then((r) => r.body);
const convOf = async (line: string) => (await t.rowsA<{ id: number }>(`SELECT id FROM conversations WHERE channel = 'text' AND visitor_key = $1`, [line]))[0].id;
const SET = JSON.parse(readFileSync("tests/optout-set.json", "utf8")) as { stop: string[]; start: string[]; neither: string[] };

describe("consent record (task 93)", () => {
  it("a person who texts us first has a record of how they agreed, with their own words, written once", async () => {
    await t.textIn({ From: "+12025550150", Body: "Hi, is my bike ready?" });
    await t.textIn({ From: "+12025550150", Body: "Hello?" });
    const got = (await t.call(t.cookieA, `/api/desk/consents?address=${encodeURIComponent("(202) 555-0150")}`)).body.consents as Array<any>;
    expect(got.length).toBe(1);
    expect(got[0]).toMatchObject({ channel: "text", address: "+12025550150", how: "They wrote to us first on this channel", words: "Hi, is my bike ready?", recorded_by: "customer", revoked_at: null });
    expect((await t.call(t.cookieB, `/api/desk/consents?address=${encodeURIComponent("+12025550150")}`)).body.consents).toEqual([]);
  });

  it("the door refuses a text to a number with no record of agreement, even with a real yes on a real draft", async () => {
    const { sendToCustomer } = await import("../src/server/sendDoor");
    const conv = await convOf("+12025550150");
    const draft = await t.waitingDraft(conv);
    await t.rowsA(`UPDATE drafts SET approved_by = $2 WHERE id = $1`, [draft.id, t.userA]);
    calls = [];
    const out = await sendToCustomer({ account: { id: t.accountA, name: "Harbor Bikes", text_line: "+12025550100" }, approval: { by: "pressed", userId: t.userA, draftId: draft.id }, channel: "text", to: "+12025550159", body: draft.body, conversationId: conv, inReplyTo: draft.in_reply_to });
    expect(out.sent).toBe(false); expect(out.refused).toBe("Nothing was sent: there is no record that this person agreed to be texted.");
    expect(calls).toEqual([]);
    await t.rowsA(`UPDATE drafts SET approved_by = NULL WHERE id = $1`, [draft.id]);
    expect((await post(`/api/desk/drafts/${draft.id}/send`, {})).sent).toBe(true);
  });

  it("asking to stop ends the agreement and says how; a later reply is refused", async () => {
    await t.textIn({ From: "+12025550151", Body: "Do you ship parts?" });
    await t.textIn({ From: "+12025550151", Body: "please stop texting me" });
    const c = ((await t.call(t.cookieA, `/api/desk/consents?address=${encodeURIComponent("+12025550151")}`)).body.consents as Array<any>)[0];
    expect(c.revoked_at).not.toBeNull(); expect(c.revoked_how).toBe("They asked to stop: please stop texting me");
    expect((await post(`/api/desk/conversations/${await convOf("+12025550151")}/reply`, { body: "Sorry to see you go" })).sent).toBe(false);
  });
});

describe("stop words, plain requests, and one confirmation (task 94)", () => {
  it("every message in the set is read the right way", async () => {
    const { isOptOutRequest } = await import("../src/server/standInReader");
    const { isStartWord } = await import("../src/server/texting");
    expect(SET.stop.length).toBeGreaterThanOrEqual(40);
    for (const m of SET.stop) { expect(isOptOutRequest(m), `stop: ${m}`).toBe(true); expect(isStartWord(m), `not start: ${m}`).toBe(false); }
    for (const m of SET.start) { expect(isStartWord(m), `start: ${m}`).toBe(true); expect(isOptOutRequest(m), `not stop: ${m}`).toBe(false); }
    for (const m of SET.neither) { expect(isOptOutRequest(m), `not stop: ${m}`).toBe(false); expect(isStartWord(m), `not start: ${m}`).toBe(false); }
  });

  it("with no approved confirmation text, a stop request is honoured in silence", async () => {
    calls = [];
    await t.textIn({ From: "+12025550152", Body: "Do you ship parts?" });
    await t.textIn({ From: "+12025550152", Body: "STOP" });
    expect(calls).toEqual([]);
    expect((await t.rowsA(`SELECT opt_out_text FROM customers WHERE phone = '+12025550152'`))[0].opt_out_text).toBe(true);
  });

  it("with an approved text, a stop request gets exactly one confirmation, and nothing after it", async () => {
    const TEXT = "Harbor Bikes: you will get no more texts from us. Reply START to hear from us again.";
    expect(await post("/api/desk/stop-confirmation", { text: TEXT, approve: true })).toMatchObject({ ok: true, approved: true });
    calls = [];
    await t.textIn({ From: "+12025550153", Body: "Do you ship parts?" });
    await t.textIn({ From: "+12025550153", Body: "Stop" });
    expect(calls).toEqual([{ to: "+12025550153", body: TEXT }]);
    const conv = await convOf("+12025550153");
    expect((await t.rowsA(`SELECT 1 FROM audit WHERE conversation_id = $1 AND action = 'stop_confirmed'`, [conv])).length).toBe(1);
    // A person's reply is still refused, and a second stop while already stopped gets one more confirmation at most.
    expect((await post(`/api/desk/conversations/${conv}/reply`, { body: "One last thing" })).sent).toBe(false);
    expect(calls.length).toBe(1);
  });

  it("the confirmation's standing yes covers those words, by text, in answer to a stop request, and nothing else", async () => {
    const { sendToCustomer } = await import("../src/server/sendDoor");
    const conv = await convOf("+12025550153");
    const base = { account: { id: t.accountA, name: "Harbor Bikes", text_line: "+12025550100" }, approval: { by: "standing" as const, what: "stop_confirmation" as const }, to: "+12025550153", conversationId: conv };
    const TEXT = (await t.rowsA(`SELECT stop_text FROM account_settings`))[0].stop_text as string;
    calls = [];
    expect((await sendToCustomer({ ...base, channel: "text", body: "Buy our winter tyres!", inReplyTo: 1 })).refused).toMatch(/not the words that were approved/);
    expect((await sendToCustomer({ ...base, channel: "email", body: TEXT, inReplyTo: 1 })).refused).toMatch(/by text only/);
    expect((await sendToCustomer({ ...base, channel: "text", body: TEXT, inReplyTo: null })).refused).toMatch(/answers a stop request/);
    // The same stop request cannot be confirmed twice.
    const stopId = (await t.rowsA(`SELECT max(id) AS id FROM messages WHERE conversation_id = $1 AND sender = 'customer'`, [conv]))[0].id;
    expect((await sendToCustomer({ ...base, channel: "text", body: TEXT, inReplyTo: stopId })).sent).toBe(false);
    expect(calls).toEqual([]);
    await post("/api/desk/stop-confirmation", { text: `${TEXT} Also try our sale.`, approve: false });
    await t.textIn({ From: "+12025550154", Body: "Do you ship parts?" }); await t.textIn({ From: "+12025550154", Body: "STOP" });
    expect(calls).toEqual([]);
    await post("/api/desk/stop-confirmation", { text: null, approve: false });
  });
});

describe("opt back in, and the opt-out view (task 95)", () => {
  it("texting START lifts the person's own opt-out, writes a new record of agreement, and replies can go again", async () => {
    const line = "+12025550152";
    const conv = await convOf(line);
    expect((await post(`/api/desk/conversations/${conv}/reply`, { body: "Yes we ship parts." })).sent).toBe(false);
    const r = await t.textIn({ From: line, Body: "START" });
    expect(r.status).toBe(200);
    expect((await t.rowsA(`SELECT opt_out_text FROM customers WHERE phone = $1`, [line]))[0].opt_out_text).toBe(false);
    const consents = (await t.call(t.cookieA, `/api/desk/consents?address=${encodeURIComponent(line)}`)).body.consents as Array<any>;
    expect(consents.map((c) => [c.how, c.revoked_at === null])).toEqual([["They wrote to us first on this channel", false], ["They texted a word that asks to be texted again", true]]);
    expect((await t.rowsA(`SELECT 1 FROM audit WHERE conversation_id = $1 AND action = 'opted_back_in'`, [conv])).length).toBe(1);
    expect(await t.waitingDraft(conv)).toBeDefined();
    calls = [];
    expect((await post(`/api/desk/conversations/${conv}/reply`, { body: "Yes we ship parts." })).sent).toBe(true);
    expect(calls.map((c) => c.to)).toEqual([line]);
  });

  it("the opt-out view lists everyone who asked to stop, on either channel, and only this account's", async () => {
    await t.mailIn({ from: "optview@example.com", subject: "unsubscribe", text: "unsubscribe" });
    const list = (await t.call(t.cookieA, "/api/desk/opt-outs")).body.optOuts as Array<any>;
    expect(list.find((c) => c.email === "optview@example.com")).toMatchObject({ opt_out_email: true, opt_out_text: false });
    expect(list.find((c) => c.phone === "+12025550151")).toMatchObject({ opt_out_text: true });
    expect(list.some((c) => c.phone === "+12025550152")).toBe(false);
    expect((await t.call(t.cookieB, "/api/desk/opt-outs")).body.optOuts).toEqual([]);
  });

  it("a person on the team can mark someone as opted out, with a reason; nobody on the team can opt them back in", async () => {
    await t.textIn({ From: "+12025550155", Body: "Do you ship parts?" });
    const id = (await t.rowsA(`SELECT id FROM customers WHERE phone = '+12025550155'`))[0].id;
    expect((await post(`/api/desk/customers/${id}/opt-out`, { channel: "text", note: "" })).ok).toBe(false);
    expect((await post(`/api/desk/customers/${id}/opt-out`, { channel: "text", note: "x" }, t.cookieB)).ok).toBe(false);
    expect((await post(`/api/desk/customers/${id}/opt-out`, { channel: "email", note: "asked on the phone" })).why).toMatch(/no email address/);
    expect((await post(`/api/desk/customers/${id}/opt-out`, { channel: "text", note: "Asked on the phone on Tuesday" })).ok).toBe(true);
    expect((await post(`/api/desk/conversations/${await convOf("+12025550155")}/reply`, { body: "Hello" })).sent).toBe(false);
    const audit = (await t.rowsA(`SELECT actor, detail FROM audit WHERE action = 'opted_out' AND detail->>'by' = 'hand'`))[0];
    expect(audit.actor).toBe(`person:${t.userA}`); expect(audit.detail.words).toBe("Asked on the phone on Tuesday");
    // There is no staff address that lifts an opt-out.
    const { readFileSync: read } = await import("node:fs");
    expect(read("src/server/api.ts", "utf8")).not.toMatch(/opt-?in|optBackIn/i);
  });
});

describe("quiet hours for texts (task 96)", () => {
  it("works out whether it is quiet in a time zone, and when the quiet ends", async () => {
    const { quietUntil } = await import("../src/server/texting");
    const d = (iso: string) => new Date(iso);
    // 21:00 to 08:00 in New York (five hours behind UTC in January).
    expect(quietUntil("21:00", "08:00", "America/New_York", d("2027-01-12T01:59:00Z"))).toBeNull();                                       // 20:59
    expect(quietUntil("21:00", "08:00", "America/New_York", d("2027-01-12T02:00:00Z"))!.toISOString()).toBe("2027-01-12T13:00:00.000Z");  // 21:00, ends 08:00 next day
    expect(quietUntil("21:00", "08:00", "America/New_York", d("2027-01-12T10:00:00Z"))!.toISOString()).toBe("2027-01-12T13:00:00.000Z");  // 05:00, ends 08:00 today
    expect(quietUntil("21:00", "08:00", "America/New_York", d("2027-01-12T13:00:00Z"))).toBeNull();                                       // 08:00 exactly
    // The same instant is day in Lisbon and night in Tokyo.
    expect(quietUntil("21:00", "08:00", "Europe/Lisbon", d("2027-01-12T15:00:00Z"))).toBeNull();
    expect(quietUntil("21:00", "08:00", "Asia/Tokyo", d("2027-01-12T15:00:00Z"))!.toISOString()).toBe("2027-01-12T23:00:00.000Z");
    // A daytime quiet period, and bad settings.
    expect(quietUntil("12:00", "13:00", "UTC", d("2027-01-12T12:30:00Z"))!.toISOString()).toBe("2027-01-12T13:00:00.000Z");
    expect(quietUntil(null, null, "UTC", d("2027-01-12T03:00:00Z"))).toBeNull();
    expect(quietUntil("9pm", "8am", "UTC", d("2027-01-12T03:00:00Z"))).toBeNull();
    expect(quietUntil("08:00", "08:00", "UTC", d("2027-01-12T03:00:00Z"))).toBeNull();
  });

  it("the door holds a text during the customer's quiet hours and says when it can go; the customer's own zone wins over the account's", async () => {
    const { sendToCustomer } = await import("../src/server/sendDoor");
    await post("/api/desk/settings", { timezone: "Europe/Lisbon", quietStart: "21:00", quietEnd: "08:00" });
    await t.textIn({ From: "+12025550156", Body: "Do you ship parts?" });
    const conv = await convOf("+12025550156");
    const draft = await t.waitingDraft(conv);
    await t.rowsA(`UPDATE drafts SET approved_by = $2 WHERE id = $1`, [draft.id, t.userA]);
    const order = { account: { id: t.accountA, name: "Harbor Bikes", text_line: "+12025550100" }, approval: { by: "pressed" as const, userId: t.userA, draftId: draft.id }, channel: "text" as const, to: "+12025550156", body: draft.body, conversationId: conv, inReplyTo: draft.in_reply_to };
    calls = [];
    // 23:00 in Lisbon: quiet by the account's zone.
    const night = await sendToCustomer({ ...order, now: new Date("2027-01-12T23:00:00Z") });
    expect(night.sent).toBe(false); expect(night.quietUntil).toBe("2027-01-13T08:00:00.000Z"); expect(night.refused).toMatch(/quiet hours for this customer/);
    // The customer is known to be in Tokyo, where that instant is 08:00: not quiet.
    await t.rowsA(`UPDATE customers SET timezone = 'Asia/Tokyo' WHERE phone = '+12025550156'`);
    expect((await sendToCustomer({ ...order, now: new Date("2027-01-12T23:00:00Z") })).sent).toBe(true);
    expect(calls.length).toBe(1);
    expect((await t.rowsA(`SELECT detail FROM audit WHERE conversation_id = $1 AND action = 'send_refused'`, [conv]))[0].detail.why).toMatch(/quiet hours/);
  });

  it("quiet hours do not hold an email, and with none set a text goes at any hour", async () => {
    const { sendToCustomer } = await import("../src/server/sendDoor");
    const mail = (await t.mailIn({ from: "quiet@example.com", text: "Do you ship parts?" })).body.conversationId;
    const d = await t.waitingDraft(mail);
    await t.rowsA(`UPDATE drafts SET approved_by = $2 WHERE id = $1`, [d.id, t.userA]);
    expect((await sendToCustomer({ account: { id: t.accountA, name: "Harbor Bikes" }, approval: { by: "pressed", userId: t.userA, draftId: d.id }, channel: "email", to: "quiet@example.com", body: d.body, conversationId: mail, inReplyTo: d.in_reply_to, now: new Date("2027-01-12T23:00:00Z") })).sent).toBe(true);
    expect((await post("/api/desk/settings", { quietStart: "nonsense", quietEnd: "08:00" })).quietStart).toBeNull();
    await t.textIn({ From: "+12025550157", Body: "Do you ship parts?" });
    const conv = await convOf("+12025550157"), td = await t.waitingDraft(conv);
    await t.rowsA(`UPDATE drafts SET approved_by = $2 WHERE id = $1`, [td.id, t.userA]);
    expect((await sendToCustomer({ account: { id: t.accountA, name: "Harbor Bikes", text_line: "+12025550100" }, approval: { by: "pressed", userId: t.userA, draftId: td.id }, channel: "text", to: "+12025550157", body: td.body, conversationId: conv, inReplyTo: td.in_reply_to, now: new Date("2027-01-12T03:00:00Z") })).sent).toBe(true);
  });
});

describe("long texts (task 102)", () => {
  it("counts the parts a text will be cut into, for plain letters and for anything outside the basic set", async () => {
    const { segmentsOf } = await import("../src/server/texting");
    expect(segmentsOf("")).toMatchObject({ parts: 0, encoding: "basic" });
    expect(segmentsOf("a".repeat(160))).toMatchObject({ encoding: "basic", characters: 160, parts: 1, perPart: 160 });
    expect(segmentsOf("a".repeat(161))).toMatchObject({ parts: 2, perPart: 153 });
    expect(segmentsOf("a".repeat(306))).toMatchObject({ parts: 2 });
    expect(segmentsOf("a".repeat(307))).toMatchObject({ parts: 3 });
    // The euro sign and brackets are in the basic set but take two places.
    expect(segmentsOf(`${"a".repeat(158)}[`)).toMatchObject({ encoding: "basic", characters: 160, parts: 1 });
    expect(segmentsOf(`${"a".repeat(159)}[`)).toMatchObject({ characters: 161, parts: 2 });
    // One character outside the set changes the whole text to 70 per part.
    const curly = String.fromCharCode(0x2019), smile = String.fromCodePoint(0x1f600);
    expect(segmentsOf(`It${curly}s ready`)).toMatchObject({ encoding: "unicode", parts: 1, perPart: 70, unusual: [curly] });
    expect(segmentsOf("a".repeat(70) + curly)).toMatchObject({ encoding: "unicode", characters: 71, parts: 2, perPart: 67 });
    expect(segmentsOf(smile)).toMatchObject({ encoding: "unicode", characters: 2, parts: 1 });
    expect(segmentsOf("Olá, está pronto")).toMatchObject({ encoding: "unicode" });
    expect(segmentsOf("Hallo, schön")).toMatchObject({ encoding: "basic" });
  });

  it("the desk can ask how long a text is, and the door refuses one that would be cut into too many parts", async () => {
    expect(await post("/api/desk/text-size", { text: "a".repeat(161) })).toMatchObject({ parts: 2, perPart: 153, encoding: "basic" });
    await t.textIn({ From: "+12025550158", Body: "Do you ship parts?" });
    const conv = await convOf("+12025550158");
    calls = [];
    const tooLong = await post(`/api/desk/conversations/${conv}/reply`, { body: "word ".repeat(400) });
    expect(tooLong.sent).toBe(false); expect(tooLong.refused).toMatch(/cut into 14 parts\. The most is 10/);
    expect(calls).toEqual([]);
    expect((await post(`/api/desk/conversations/${conv}/reply`, { body: "word ".repeat(300) })).sent).toBe(true);
  });
});

describe("one person at a time (task 103)", () => {
  it("there is no way to text a list: the door refuses one, and no staff address takes more than one recipient", async () => {
    const { sendToCustomer, ONE_AT_A_TIME } = await import("../src/server/sendDoor");
    await t.textIn({ From: "+12025550160", Body: "Do you ship parts?" });
    const conv = await convOf("+12025550160"), d = await t.waitingDraft(conv);
    await t.rowsA(`UPDATE drafts SET approved_by = $2 WHERE id = $1`, [d.id, t.userA]);
    const order = { account: { id: t.accountA, name: "Harbor Bikes", text_line: "+12025550100" }, approval: { by: "pressed" as const, userId: t.userA, draftId: d.id }, channel: "text" as const, body: d.body, conversationId: conv, inReplyTo: d.in_reply_to };
    calls = [];
    for (const to of [["+12025550160", "+12025550150"], "+12025550160,+12025550150", "+12025550160; +12025550150", []]) expect((await sendToCustomer({ ...order, to: to as string | string[] })).sent, JSON.stringify(to)).toBe(false);
    expect((await sendToCustomer({ ...order, to: ["+12025550160", "+12025550150"] })).refused).toBe(ONE_AT_A_TIME);
    expect((await sendToCustomer({ ...order, to: "+12025550160", cc: ["+12025550150"] })).refused).toMatch(/only an email can carry copies/i);
    expect(calls).toEqual([]);
    const { readFileSync: read } = await import("node:fs");
    const api = read("src/server/api.ts", "utf8");
    expect(api).not.toMatch(/recipients|broadcast|campaign|bulk/i);
  });
});

describe("phone numbers from several countries (task 104)", () => {
  // Every number here is from a range its country keeps for films and examples, so none can be a real person's.
  const CASES: Array<[string, string, string]> = [
    ["US", "(202) 555-0143", "+12025550143"], ["US", "202.555.0143", "+12025550143"], ["US", "1 202 555 0143", "+12025550143"], ["US", "+1 (202) 555-0143", "+12025550143"],
    ["GB", "020 7946 0018", "+442079460018"], ["GB", "07700 900123", "+447700900123"], ["GB", "+44 7700 900123", "+447700900123"], ["US", "0044 7700 900123", "+447700900123"],
    ["AU", "0491 570 156", "+61491570156"], ["AU", "+61 491 570 156", "+61491570156"],
    ["FR", "01 99 00 12 34", "+33199001234"], ["US", "+33 1 99 00 12 34", "+33199001234"],
    ["DE", "030 23125 123", "+493023125123"], ["DE", "+49 (0)30 23125 123", "+493023125123"],
    ["IE", "020 912 3456", "+353209123456"],
  ];
  it("reads each number into one international spelling, by the country it was typed in", async () => {
    const { phoneKey } = await import("../src/server/phone");
    for (const [country, typed, want] of CASES) expect(phoneKey(typed, country as never), `${country}: ${typed}`).toBe(want);
    expect(phoneKey("")).toBe(""); expect(phoneKey(null)).toBe(""); expect(phoneKey("call me")).toBe("");
  });

  it("the same line written in different ways is one customer and one opt-out, and the default country comes from the setting", async () => {
    const { phoneKey, phoneForPeople, phoneCountry, defaultCountry } = await import("../src/server/phone");
    expect(defaultCountry()).toBe("US");
    process.env.INBOX_DEFAULT_COUNTRY = "GB";
    try { expect(defaultCountry()).toBe("GB"); expect(phoneKey("07700 900123")).toBe("+447700900123"); } finally { delete process.env.INBOX_DEFAULT_COUNTRY; }
    expect(phoneForPeople("+447700900123")).toBe("+44 7700 900123"); expect(phoneCountry("+61491570156")).toBe("AU");
    await t.textIn({ From: "+447700900123", Body: "Do you ship parts?" });
    await t.textIn({ From: "+44 7700 900123", Body: "Hello?" });
    expect((await t.rowsA(`SELECT count(*)::int n FROM customers WHERE phone = '+447700900123'`))[0].n).toBe(1);
    expect((await t.rowsA(`SELECT count(*)::int n FROM messages WHERE conversation_id = $1 AND sender = 'customer'`, [await convOf("+447700900123")]))[0].n).toBe(2);
    await t.textIn({ From: "+447700900123", Body: "STOP" });
    const { optedOut } = await import("../src/server/optOuts");
    const stopped = await optedOut(t.accountA);
    for (const n of ["+447700900123", "+44 7700 900123", "0044 7700 900123"]) expect(stopped.hasLine(n), n).toBe(true);
  });
});
