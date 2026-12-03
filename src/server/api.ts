/** The staff API: everything the inbox screen calls. Every address here needs a signed-in person. */
import { staffing, staffingInput } from "./staffing";
import type { Express, Request, Response } from "express";
import { audit, auditFor, exportAudit, verifyAudit } from "./audit";
import { IMPORT_SOURCES, importHistory, parseExport, type ImportSource } from "./importers";
import { EXAMPLE_DESKS, firstRun, loadExampleDesk, removeExampleData, type ExampleDesk } from "./exampleDesk";
import { identitySecretState, newIdentitySecret } from "./chatIdentity";
import { saveWordGroups, wordGroupsOf } from "./knowledge";
import { apiKeyActivity, createApiKey, listApiKeys, revokeApiKey, SCOPES } from "./publicApi";
import { applyRetention, erasePerson, exportPerson, listErasures, restoreErased, saveRetention } from "./privacy";
import { COOKIE, cookieOf, ipOfRequest, needStaff, SESSION_DAYS, signIn, signOut, staffOf, type Authed, isBackground, sessionIdle, touchSession } from "./auth";
import { ROLE_LABEL, ROLES, RULES, type Role } from "./roles";
import { addPerson, changeMyPassword, changePerson, listPeople, saveSessionRules, sessionRules, signOutPerson, twoStepConfirm, twoStepDisable, twoStepStart } from "./people";
import { saveSso, ssoFinish, ssoOf, ssoStart } from "./sso";
import { sys, withAccount } from "./db";
import { approveAndSend, discardDraft, readConversation, replyAsPerson, saveSignature, signatureIn, takeOver, undoSend, type SendOptions } from "./desk";
import { listMailboxes, pollMailbox, saveMailbox } from "./mailbox";
import { clearBounce, setAcknowledgement, setStopConfirmation } from "./emailEvents";
import { consentsFor, optOutByHand, optOutList, segmentsOf } from "./texting";
import { channelByName, channelNames } from "./channels";
import { actionsFor, approveAction, cancelAction, proposeAction, saveCustomAction, saveLimit } from "./actions";
import { saveConnector } from "./connector";
import { EVENTS, listWebhooks, saveWebhook } from "./events";
import { listFields, saveField, setCustomerFields } from "./fields";
import { attachFilled, fillForm, linkForm, listForms, MAX_FORM_BYTES, saveForm } from "./forms";
import { lineFor, setChannelLine } from "./inbound";
import { customerPage, listCustomers, mergeCustomers, mergeTickets, undoMerge } from "./customers";
import { rulesOf, saveRules } from "./rules";
import { listRules, listTeams, ruleLog, saveRule, saveTeam, setTicketTeam } from "./routing";
import { saveSettings, settingsOf, BadSetting } from "./settings";
import { acceptSuggestion, dismissSuggestion } from "./suggest";
import { articleFromTicket, closeReview, gaps, listReviews, listSamples, markWrong, sampleAnswers, sampleScores, scoreSample } from "./reviews";
import { dashboard, eventExport, repeatContacts, ticketFacts, timesBy } from "./analytics";
import { makeSummary, markJunk, nowViewing, snooze } from "./workflow";
import { addNote, assign, fillSavedReply, listSavedReplies, saveSavedReply, searchConversations, setPriority, setStatus, tag, teamOf, ticketExtras } from "./tickets";
import { makeDraft } from "./answerer";
import { inboxAddressFor } from "./emailAddress";
import { ENV } from "./env";
import { modelName } from "./model";
import { listArticles, restoreVersion, saveArticle, versionsOf } from "./knowledge";
import { fromUrl, importArticle, MAX_IMPORT_BYTES, readFile } from "./imports";
import { LIMITS, makeLimiter } from "./rateLimit";

/** Exported so tests that sign in many times can clear it. */
export const loginLimiter = makeLimiter(LIMITS.login);
const chatKeyOf = async (accountId: number): Promise<string> => (await sys((q) => q.query<{ chat_key: string }>(`SELECT chat_key FROM accounts WHERE id = $1`, [accountId]))).rows[0]?.chat_key ?? "";
const idOf = (req: Request): number => Number(req.params.id);
const wrap = (fn: (req: Authed, res: Response) => Promise<unknown>) => (req: Request, res: Response) => {
  fn(req as Authed, res).catch((e) => { console.error("[api]", (e as Error)?.message); if (!res.headersSent) res.status(500).json({ error: "Something went wrong." }); });
};

export function registerApi(app: Express): void {
  const cookieFor = (token: string) => `${COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}${ENV.publicUrl.startsWith("https") ? "; Secure" : ""}`;
  app.post("/api/login", async (req, res) => {
    try {
      if (req.headers["x-inbox"] !== "1") return res.status(403).json({ error: "This request did not come from the app." });
      if (!loginLimiter.allow(req.ip ?? "unknown", 0)) return res.status(429).json({ error: "Too many tries. Please wait a few minutes." });
      const got = await signIn(String(req.body?.email ?? ""), String(req.body?.password ?? ""), typeof req.body?.code === "string" ? req.body.code : undefined, ipOfRequest(req));
      if (!got) return res.status(401).json({ error: "That email and password do not match." });
      if ("refused" in got) return res.status(403).json({ error: got.refused });
      if ("needCode" in got) return res.status(401).json({ error: req.body?.code ? "That code is not right." : "Type the code from your authenticator app.", needCode: true });
      res.setHeader("Set-Cookie", cookieFor(got.token));
      await audit(got.staff.accountId, { kind: "person", userId: got.staff.userId }, "signed_in", null, {});
      res.json({ name: got.staff.name, account: got.staff.accountName });
    } catch (e) { console.error("[login]", (e as Error)?.message); res.status(500).json({ error: "Something went wrong." }); }
  });
  app.post("/api/logout", async (req, res) => {
    // If the session could not be ended on the server, say so: telling someone they are signed out when they are not would be a lie.
    try { await signOut(cookieOf(req)); }
    catch (e) { console.error("[logout]", (e as Error)?.message); return res.status(500).json({ error: "You could not be signed out just now. Close the browser, and try again." }); }
    res.setHeader("Set-Cookie", `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
    res.json({ ok: true });
  });
  // Single sign-on. Start gives the address to send the browser to; the callback is where the sign-in system sends it back.
  app.post("/api/sso/start", async (req, res) => {
    try {
      if (!loginLimiter.allow(`sso:${req.ip ?? "unknown"}`, 0)) return res.status(429).json({ error: "Too many tries. Please wait a few minutes." });
      const out = await ssoStart(String(req.body?.email ?? ""));
      "url" in out ? res.json(out) : res.status(404).json({ error: out.why });
    } catch (e) { console.error("[sso]", (e as Error)?.message); res.status(500).json({ error: "Something went wrong." }); }
  });
  app.get("/api/sso/callback", async (req, res) => {
    const page = (text: string) => res.status(400).set("Content-Type", "text/html; charset=utf-8").set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'").send(`<!doctype html><meta charset="utf-8"><title>Sign-in</title><body style="font:16px system-ui;max-width:420px;margin:15vh auto;padding:0 16px"><h1 style="font-size:22px">You were not signed in</h1><p>${text.replace(/[<>&]/g, "")}</p><p><a href="/">Back to sign-in</a></p>`);
    try {
      const out = await ssoFinish(String(req.query.code ?? ""), String(req.query.state ?? ""), ipOfRequest(req));
      if ("why" in out) return page(out.why);
      res.setHeader("Set-Cookie", cookieFor(out.token));
      res.redirect(302, "/");
    } catch (e) { console.error("[sso]", (e as Error)?.message); page("Something went wrong."); }
  });
  app.get("/api/me", async (req, res) => {
    // A failed read of the session is a failure (500), not "you are signed out" (401).
    let staff: Awaited<ReturnType<typeof staffOf>>;
    try { staff = await staffOf(cookieOf(req), ipOfRequest(req), isBackground(req)); }
    catch (e) { console.error("[me]", (e as Error)?.message); return res.status(500).json({ error: "Something went wrong." }); }
    if (!staff) return res.status(401).json({ error: "Please sign in." });
    const acct = { id: staff.accountId, name: staff.accountName };
    res.json({
      name: staff.name, email: staff.email, role: staff.role, roleLabel: ROLE_LABEL[staff.role as Role] ?? staff.role, account: staff.accountName, textLine: staff.textLine, chatKey: await chatKeyOf(staff.accountId),
      forwardingAddress: inboxAddressFor(acct), model: modelName(),
      sending: ENV.liveSend ? "live" : "catcher (nothing leaves this machine)",
    });
  });

  app.use("/api/desk", needStaff);
  // People, roles and sign-in rules. The rule table in roles.ts keeps these to owners.
  app.get("/api/desk/people", wrap(async (req, res) => res.json({ people: await listPeople(req.staff), roles: ROLES.map((r) => ({ role: r, label: ROLE_LABEL[r] })), rules: RULES.map(([method, , needs, what]) => ({ method, needs, what })) })));
  app.post("/api/desk/people", wrap(async (req, res) => res.json(await addPerson(req.staff, req.body ?? {}))));
  app.post("/api/desk/people/:id", wrap(async (req, res) => res.json(await changePerson(req.staff, idOf(req), { role: req.body?.role, active: req.body?.active }))));
  app.post("/api/desk/people/:id/sign-out", wrap(async (req, res) => res.json(await signOutPerson(req.staff, idOf(req)))));
  app.get("/api/desk/session-rules", wrap(async (req, res) => res.json(await sessionRules(req.staff))));
  app.post("/api/desk/session-rules", wrap(async (req, res) => res.json(await saveSessionRules(req.staff, req.body ?? {}, ipOfRequest(req)))));
  app.get("/api/desk/sso", wrap(async (req, res) => res.json(await ssoOf(req.staff))));
  app.post("/api/desk/sso", wrap(async (req, res) => res.json(await saveSso(req.staff, req.body ?? {}))));
  app.post("/api/desk/two-step/start", wrap(async (req, res) => res.json(await twoStepStart(req.staff))));
  app.post("/api/desk/two-step/confirm", wrap(async (req, res) => res.json(await twoStepConfirm(req.staff, String(req.body?.code ?? "")))));
  app.post("/api/desk/two-step/disable", wrap(async (req, res) => res.json(await twoStepDisable(req.staff, String(req.body?.code ?? "")))));
  // How long before this session is ended for idleness. Asking does not count as using the desk; "stay" does.
  app.get("/api/desk/session", wrap(async (req, res) => res.json(await sessionIdle(cookieOf(req)))));
  app.post("/api/desk/session/stay", wrap(async (req, res) => { await touchSession(cookieOf(req)); res.json({ ok: true, ...(await sessionIdle(cookieOf(req))) }); }));
  app.post("/api/desk/my-password", wrap(async (req, res) => res.json(await changeMyPassword(req.staff, String(req.body?.current ?? ""), String(req.body?.next ?? "")))));
  app.post("/api/desk/sign-out-everywhere", wrap(async (req, res) => res.json(await signOutPerson(req.staff, req.staff.userId))));
  app.get("/api/desk/conversations", wrap(async (req, res) => {
    const s = (k: string) => (typeof req.query[k] === "string" ? (req.query[k] as string) : undefined);
    const view = s("view");
    res.json({ conversations: await searchConversations(req.staff, { view: view === "mine" || view === "unassigned" || view === "junk" || view === "snoozed" ? view : "all", status: s("status"), tag: s("tag"), q: s("q"), priority: s("priority"), team: s("team") }) });
  }));
  app.get("/api/desk/team", wrap(async (req, res) => res.json({ me: req.staff.userId, team: await teamOf(req.staff.accountId) })));
  app.get("/api/desk/conversations/:id", wrap(async (req, res) => {
    const got = await readConversation(req.staff, idOf(req));
    if (!got) return res.status(404).json({ error: "There is no such conversation." });
    res.json({ ...got, ...(await ticketExtras(req.staff, idOf(req))), ruleLog: await ruleLog(req.staff, idOf(req)) });
  }));
  const sendOptions = (b: any): SendOptions => ({ sendAnyway: b?.sendAnyway === true, ...(Array.isArray(b?.cc) ? { cc: b.cc.map(String) } : {}), ...(Array.isArray(b?.files) ? { files: b.files } : {}), ...(typeof b?.sendAt === "string" ? { sendAt: b.sendAt } : {}) });
  app.post("/api/desk/conversations/:id/reply", wrap(async (req, res) => res.json(await replyAsPerson(req.staff, idOf(req), String(req.body?.body ?? ""), sendOptions(req.body)))));
  app.post("/api/desk/drafts/:id/undo", wrap(async (req, res) => res.json(await undoSend(req.staff, idOf(req)))));
  app.get("/api/desk/signature", wrap(async (req, res) => res.json({ signature: await withAccount(req.staff.accountId, (q) => signatureIn(q, req.staff.userId, null)) })));
  app.post("/api/desk/signature", wrap(async (req, res) => res.json(await saveSignature(req.staff, req.body?.teamId ? "team" : "person", req.body?.teamId ? Number(req.body.teamId) : req.staff.userId, String(req.body?.body ?? "")))));
  app.get("/api/desk/mailboxes", wrap(async (req, res) => res.json({ mailboxes: await listMailboxes(req.staff) })));
  app.post("/api/desk/mailboxes", wrap(async (req, res) => res.json(await saveMailbox(req.staff, req.body ?? {}))));
  app.post("/api/desk/mailboxes/:id/check", wrap(async (req, res) => res.json(await pollMailbox(req.staff.accountId, idOf(req)))));
  app.post("/api/desk/acknowledgement", wrap(async (req, res) => res.json(await setAcknowledgement(req.staff, req.body?.text ?? null, req.body?.approve === true))));
  // Actions: a proposal says what would happen; only the approve address runs anything, once.
  app.get("/api/desk/actions", wrap(async (req, res) => res.json({ actions: (await actionsFor(req.staff.accountId)).map((a) => ({ name: a.name, label: a.label, changes: a.changes, inputs: a.inputs })),
    limits: (await withAccount(req.staff.accountId, (q) => q.query(`SELECT action, max_amount, max_per_day FROM action_limits ORDER BY action`))).rows,
    connected: (await withAccount(req.staff.accountId, (q) => q.query(`SELECT base_url FROM connectors LIMIT 1`))).rows[0]?.base_url ?? null })));
  app.post("/api/desk/conversations/:id/actions", wrap(async (req, res) => res.json(await proposeAction(req.staff.accountId, { kind: "person", staff: req.staff }, idOf(req), String(req.body?.action ?? ""), req.body?.input))));
  app.post("/api/desk/actions/:id/approve", wrap(async (req, res) => res.json(await approveAction(req.staff, idOf(req)))));
  app.post("/api/desk/actions/:id/cancel", wrap(async (req, res) => res.json(await cancelAction(req.staff, idOf(req)))));
  app.post("/api/desk/action-limits", wrap(async (req, res) => res.json(await saveLimit(req.staff, String(req.body?.action ?? ""), req.body?.maxAmount, req.body?.maxPerDay))));
  app.post("/api/desk/connector", wrap(async (req, res) => res.json(await saveConnector(req.staff, String(req.body?.baseUrl ?? ""), String(req.body?.secret ?? "")))));
  app.post("/api/desk/custom-actions", wrap(async (req, res) => res.json(await saveCustomAction(req.staff, req.body ?? {}))));
  app.get("/api/desk/chat-identity", wrap(async (req, res) => res.json(await identitySecretState(req.staff))));
  app.post("/api/desk/chat-identity/secret", wrap(async (req, res) => res.json(await newIdentitySecret(req.staff))));
  app.post("/api/desk/import", wrap(async (req, res) => {
    const source = String(req.body?.source ?? "");
    if (!(IMPORT_SOURCES as readonly string[]).includes(source)) return res.json({ ok: false, why: `Pick where the file came from: ${IMPORT_SOURCES.join(", ")}.` });
    if (typeof req.body?.content !== "string" || !req.body.content.trim()) return res.json({ ok: false, why: "Choose a file." });
    const parsed = await parseExport(source as ImportSource, req.body.content, { ownAddresses: Array.isArray(req.body?.ownAddresses) ? req.body.ownAddresses.map(String).slice(0, 50) : [] });
    if (!parsed.tickets.length) return res.json({ ok: false, why: parsed.problems[0] ?? "Nothing in the file could be read as a ticket.", problems: parsed.problems.slice(0, 50) });
    // A look before filing: what would come in, with nothing written.
    if (req.body?.dryRun === true) return res.json({ ok: true, dryRun: true, tickets: parsed.tickets.length, messages: parsed.tickets.reduce((n, t) => n + t.messages.filter((m) => m.from !== "note").length, 0), notes: parsed.tickets.reduce((n, t) => n + t.messages.filter((m) => m.from === "note").length, 0), problems: parsed.problems.slice(0, 50) });
    // A large file is filed in the background: the answer is a job to ask about, not a wait.
    if (req.body?.background === true) {
      const { enqueue } = await import("./jobs");
      const s = req.staff;
      const jobId = await enqueue("import", { source, content: req.body.content, ownAddresses: Array.isArray(req.body?.ownAddresses) ? req.body.ownAddresses.map(String).slice(0, 50) : [], staff: { userId: s.userId, accountId: s.accountId, name: s.name, email: s.email, role: s.role, accountName: s.accountName, textLine: s.textLine } }, { accountId: s.accountId, maxAttempts: 2 });
      return res.json({ ok: true, background: true, jobId, tickets: parsed.tickets.length });
    }
    res.json(await importHistory(req.staff, source as ImportSource, parsed));
  }));
  app.get("/api/desk/jobs/:id", wrap(async (req, res) => { const job = await (await import("./jobs")).jobFor(req.staff.accountId, idOf(req)); job ? res.json(job) : res.status(404).json({ error: "There is no such job." }); }));
  app.get("/api/desk/first-run", wrap(async (req, res) => {
    const people = await listPeople(req.staff);
    res.json({ ...(await firstRun(req.staff, { people: people.filter((p: any) => p.active).length, twoStep: !!people.find((p: any) => p.id === req.staff.userId)?.two_step })), examples: EXAMPLE_DESKS, mayLoad: req.staff.role === "owner" || req.staff.role === "admin" });
  }));
  app.post("/api/desk/example", wrap(async (req, res) => res.json(await loadExampleDesk(req.staff, String(req.body?.name ?? "") as ExampleDesk))));
  app.post("/api/desk/example/remove", wrap(async (req, res) => res.json(await removeExampleData(req.staff))));
  // The account's own list of words that mean the same thing, used by search.
  // What the chat would say to a question right now, and why. Nothing is filed and nobody is written to.
  app.post("/api/desk/try-question", wrap(async (req, res) => res.json(await (await import("./answerer")).tryQuestion({ id: req.staff.accountId, name: req.staff.accountName }, String(req.body?.question ?? "")))));
  app.get("/api/desk/word-list", wrap(async (req, res) => res.json({ groups: await wordGroupsOf(req.staff.accountId) })));
  app.post("/api/desk/word-list", wrap(async (req, res) => { const out = await saveWordGroups(req.staff.accountId, req.body?.groups); if (out.ok) await audit(req.staff.accountId, { kind: "person", userId: req.staff.userId }, "settings_saved", null, { wordList: out.groups.length }); res.json(out); }));
  app.get("/api/desk/api-keys", wrap(async (req, res) => res.json({ keys: await listApiKeys(req.staff), scopes: SCOPES })));
  app.post("/api/desk/api-keys", wrap(async (req, res) => res.json(await createApiKey(req.staff, req.body ?? {}))));
  app.get("/api/desk/api-keys/:id/activity", wrap(async (req, res) => res.json(await apiKeyActivity(req.staff, idOf(req)))));
  app.post("/api/desk/api-keys/:id/revoke", wrap(async (req, res) => res.json(await revokeApiKey(req.staff, idOf(req)))));
  app.get("/api/desk/webhooks", wrap(async (req, res) => res.json({ events: EVENTS, webhooks: await listWebhooks(req.staff) })));
  app.post("/api/desk/webhooks", wrap(async (req, res) => res.json(await saveWebhook(req.staff, req.body ?? {}))));
  app.get("/api/desk/fields", wrap(async (req, res) => res.json({ fields: await listFields(req.staff) })));
  app.post("/api/desk/fields", wrap(async (req, res) => res.json(await saveField(req.staff, req.body ?? {}))));
  app.post("/api/desk/customers/:id/fields", wrap(async (req, res) => res.json(await setCustomerFields(req.staff, idOf(req), req.body?.values ?? {}))));
  // Forms: upload once, link the blanks once, then fill from the ticket with no model call.
  app.get("/api/desk/forms", wrap(async (req, res) => res.json(await listForms(req.staff))));
  app.post("/api/desk/forms", wrap(async (req, res) => {
    const b64 = String(req.body?.contentBase64 ?? "");
    if (b64.length > MAX_FORM_BYTES * 1.4) return res.json({ ok: false, why: "That file is too large." });
    res.json(await saveForm(req.staff, String(req.body?.name ?? ""), String(req.body?.filename ?? "form.pdf"), new Uint8Array(Buffer.from(b64, "base64"))));
  }));
  app.post("/api/desk/forms/:id/links", wrap(async (req, res) => res.json(await linkForm(req.staff, idOf(req), req.body?.links ?? {}))));
  app.post("/api/desk/forms/:id/preview", wrap(async (req, res) => { const out = await fillForm(req.staff, idOf(req), Number(req.body?.conversationId), req.body?.typed ?? {}); res.json({ ok: out.ok, why: out.why, filled: out.filled, missing: out.missing, filename: out.filename, ...(out.pdf ? { pdfBase64: Buffer.from(out.pdf).toString("base64") } : {}) }); }));
  app.post("/api/desk/forms/:id/attach", wrap(async (req, res) => res.json(await attachFilled(req.staff, idOf(req), Number(req.body?.conversationId), req.body?.typed ?? {}, req.body?.body))));
  app.get("/api/desk/channels", wrap(async (req, res) => res.json({ channels: await Promise.all(channelNames().map(async (n) => { const p = channelByName(n)!; return { name: n, label: p.label, line: await lineFor(req.staff.accountId, n), liveKeysSet: p.configured(), replyWindowHours: p.replyWindowHours ?? null, address: `/api/inbound/channel/${n}` }; })) })));
  app.post("/api/desk/channels/:name/line", wrap(async (req, res) => res.json(await setChannelLine(req.staff.accountId, String(req.params.name), String(req.body?.line ?? "")))));
  app.post("/api/desk/stop-confirmation", wrap(async (req, res) => res.json(await setStopConfirmation(req.staff, req.body?.text ?? null, req.body?.approve === true))));
  app.get("/api/desk/opt-outs", wrap(async (req, res) => res.json({ optOuts: await optOutList(req.staff) })));
  app.post("/api/desk/customers/:id/opt-out", wrap(async (req, res) => res.json(await optOutByHand(req.staff, idOf(req), req.body?.channel === "email" ? "email" : "text", String(req.body?.note ?? "")))));
  app.get("/api/desk/consents", wrap(async (req, res) => res.json({ consents: await consentsFor(req.staff, String(req.query.address ?? "")) })));
  app.post("/api/desk/text-size", wrap(async (req, res) => res.json(segmentsOf(String(req.body?.text ?? "")))));
  app.post("/api/desk/customers/:id/clear-bounce", wrap(async (req, res) => res.json(await clearBounce(req.staff, idOf(req)))));
  app.post("/api/desk/conversations/:id/viewing", wrap(async (req, res) => res.json({ others: nowViewing(req.staff, idOf(req)) })));
  app.post("/api/desk/conversations/:id/snooze", wrap(async (req, res) => res.json(await snooze(req.staff, idOf(req), req.body?.until ?? null))));
  app.post("/api/desk/conversations/:id/junk", wrap(async (req, res) => res.json(await markJunk(req.staff, idOf(req), req.body?.junk !== false))));
  app.post("/api/desk/conversations/:id/summary", wrap(async (req, res) => res.json(await makeSummary(req.staff, idOf(req)))));
  app.post("/api/desk/conversations/:id/merge", wrap(async (req, res) => res.json(await mergeTickets(req.staff, idOf(req), Number(req.body?.into)))));
  app.post("/api/desk/merges/:id/undo", wrap(async (req, res) => res.json(await undoMerge(req.staff, idOf(req)))));
  app.get("/api/desk/customers/:id", wrap(async (req, res) => {
    const got = await customerPage(req.staff, idOf(req));
    if (!got) return res.status(404).json({ error: "There is no such customer." });
    res.json(got);
  }));
  app.post("/api/desk/customers/:id/merge", wrap(async (req, res) => res.json(await mergeCustomers(req.staff, idOf(req), Number(req.body?.into)))));
  app.post("/api/desk/conversations/:id/draft", wrap(async (req, res) => res.json({ draftId: await makeDraft({ id: req.staff.accountId, name: req.staff.accountName }, idOf(req)) })));
  app.post("/api/desk/conversations/:id/takeover", wrap(async (req, res) => res.json({ ok: await takeOver(req.staff, idOf(req), req.body?.take !== false) })));
  app.post("/api/desk/conversations/:id/status", wrap(async (req, res) => res.json(await setStatus(req.staff, idOf(req), String(req.body?.status ?? "")))));
  app.post("/api/desk/conversations/:id/assign", wrap(async (req, res) => res.json(await assign(req.staff, idOf(req), req.body?.userId == null ? null : Number(req.body.userId)))));
  app.post("/api/desk/conversations/:id/priority", wrap(async (req, res) => res.json(await setPriority(req.staff, idOf(req), String(req.body?.priority ?? ""), req.body?.dueAt))));
  app.post("/api/desk/conversations/:id/tags", wrap(async (req, res) => res.json(await tag(req.staff, idOf(req), req.body?.tag, req.body?.add !== false))));
  app.post("/api/desk/conversations/:id/notes", wrap(async (req, res) => res.json(await addNote(req.staff, idOf(req), String(req.body?.body ?? "")))));
  app.get("/api/desk/saved-replies", wrap(async (req, res) => res.json({ replies: await listSavedReplies(req.staff) })));
  app.post("/api/desk/saved-replies", wrap(async (req, res) => res.json(await saveSavedReply(req.staff, String(req.body?.title ?? ""), String(req.body?.body ?? "")))));
  app.post("/api/desk/saved-replies/:id/fill", wrap(async (req, res) => res.json(await fillSavedReply(req.staff, idOf(req), Number(req.body?.conversationId)))));
  app.post("/api/desk/drafts/:id/send", wrap(async (req, res) => res.json(await approveAndSend(req.staff, idOf(req), typeof req.body?.body === "string" ? req.body.body : undefined, sendOptions(req.body)))));
  app.post("/api/desk/drafts/:id/discard", wrap(async (req, res) => res.json({ ok: await discardDraft(req.staff, idOf(req)) })));

  app.get("/api/desk/articles", wrap(async (req, res) => res.json({ articles: await listArticles(req.staff.accountId) })));
  app.post("/api/desk/articles", wrap(async (req, res) => {
    try {
      const id = await saveArticle(req.staff.accountId, { id: Number(req.body?.id) || undefined, title: String(req.body?.title ?? ""), body: String(req.body?.body ?? ""), state: req.body?.state }, req.staff.name);
      await audit(req.staff.accountId, { kind: "person", userId: req.staff.userId }, "article_saved", null, { articleId: id });
      res.json({ id });
    } catch (e) { res.status(400).json({ error: (e as Error).message }); }
  }));
  app.get("/api/desk/articles/:id/versions", wrap(async (req, res) => res.json({ versions: await versionsOf(req.staff.accountId, idOf(req)) })));
  app.post("/api/desk/articles/:id/restore", wrap(async (req, res) => {
    const version = await restoreVersion(req.staff.accountId, idOf(req), Number(req.body?.version), req.staff.name);
    if (version == null) return res.status(404).json({ ok: false, why: "There is no such version." });
    await audit(req.staff.accountId, { kind: "person", userId: req.staff.userId }, "article_restored", null, { articleId: idOf(req), from: Number(req.body?.version), version });
    res.json({ ok: true, version });
  }));
  // Import a file (sent as base64) or a web page. Either way the article arrives as a draft for a person to read.
  app.post("/api/desk/articles/import", wrap(async (req, res) => {
    try {
      let imported;
      if (typeof req.body?.url === "string") imported = await fromUrl(req.body.url);
      else {
        const b64 = String(req.body?.contentBase64 ?? "");
        if (b64.length > MAX_IMPORT_BYTES * 1.4) return res.status(400).json({ ok: false, why: "That file is too large." });
        imported = await readFile(String(req.body?.name ?? ""), new Uint8Array(Buffer.from(b64, "base64")));
      }
      const id = await importArticle(req.staff.accountId, imported, req.staff.name);
      await audit(req.staff.accountId, { kind: "person", userId: req.staff.userId }, "article_imported", null, { articleId: id, source: imported.source });
      res.json({ ok: true, id, title: imported.title, state: "draft" });
    } catch (e) { res.status(400).json({ ok: false, why: (e as Error).message }); }
  }));
  app.post("/api/desk/conversations/:id/suggestion", wrap(async (req, res) => res.json(req.body?.dismiss === true ? await dismissSuggestion(req.staff, idOf(req)) : await acceptSuggestion(req.staff, idOf(req), req.body?.parts))));
  app.get("/api/desk/teams", wrap(async (req, res) => res.json({ teams: await listTeams(req.staff) })));
  app.post("/api/desk/teams", wrap(async (req, res) => res.json(await saveTeam(req.staff, req.body ?? {}))));
  app.post("/api/desk/conversations/:id/team", wrap(async (req, res) => res.json(await setTicketTeam(req.staff, idOf(req), req.body?.teamId == null ? null : Number(req.body.teamId)))));
  app.get("/api/desk/routing-rules", wrap(async (req, res) => res.json({ rules: await listRules(req.staff) })));
  app.post("/api/desk/routing-rules", wrap(async (req, res) => res.json(await saveRule(req.staff, req.body ?? {}))));
  app.get("/api/desk/settings", wrap(async (req, res) => res.json(await settingsOf(req.staff.accountId))));
  app.post("/api/desk/settings", wrap(async (req, res) => {
    let saved;
    try { saved = await saveSettings(req.staff.accountId, req.body ?? {}); }
    catch (e) { if (e instanceof BadSetting) return res.status(400).json({ ok: false, why: e.message, error: e.message }); throw e; }
    await audit(req.staff.accountId, { kind: "person", userId: req.staff.userId }, "settings_saved", null, {});
    res.json({ ok: true, ...saved });
  }));
  app.get("/api/desk/rules", wrap(async (req, res) => {
    const mode = (await sys((q) => q.query<{ web_chat_mode: string }>(`SELECT web_chat_mode FROM accounts WHERE id = $1`, [req.staff.accountId]))).rows[0]?.web_chat_mode ?? "answer";
    res.json({ ...(await rulesOf(req.staff.accountId)), webChatMode: mode });
  }));
  app.post("/api/desk/rules", wrap(async (req, res) => {
    const saved = await saveRules(req.staff.accountId, req.body ?? {});
    await audit(req.staff.accountId, { kind: "person", userId: req.staff.userId }, "rules_saved", null, { neverSay: saved.neverSay.length, alwaysPerson: saved.alwaysPerson.length, webChatMode: saved.webChatMode });
    res.json({ ok: true, ...saved });
  }));
  app.post("/api/desk/messages/:id/wrong", wrap(async (req, res) => res.json(await markWrong(req.staff, idOf(req), String(req.body?.reason ?? "")))));
  app.get("/api/desk/reviews", wrap(async (req, res) => res.json({ reviews: await listReviews(req.staff, "wrong") })));
  app.post("/api/desk/reviews/:id/done", wrap(async (req, res) => res.json(await closeReview(req.staff, idOf(req)))));
  app.get("/api/desk/gaps", wrap(async (req, res) => res.json({ gaps: await gaps(req.staff) })));
  app.post("/api/desk/conversations/:id/article", wrap(async (req, res) => res.json(await articleFromTicket(req.staff, idOf(req)))));
  // A file a customer sent. Always handed over as a download, never shown in the page, so it cannot run there.
  app.get("/api/desk/attachments/:id", wrap(async (req, res) => {
    const f = (await withAccount(req.staff.accountId, (q) => q.query(`SELECT filename, content FROM attachments WHERE id = $1`, [idOf(req)]))).rows[0];
    if (!f) return res.status(404).json({ error: "There is no such file." });
    res.set("Content-Type", "application/octet-stream");
    res.set("Content-Disposition", `attachment; filename="${String(f.filename).replace(/[^A-Za-z0-9._ -]/g, "_")}"`);
    res.set("Content-Security-Policy", "default-src 'none'; sandbox");
    res.send(Buffer.from(f.content));
  }));
  // Reports. A period is `from` and `to` as dates; left out, it is the last 90 days.
  const period = (req: Request) => { const to = req.query.to ? new Date(String(req.query.to)) : new Date(Date.now() + 86400_000), from = req.query.from ? new Date(String(req.query.from)) : new Date(to.getTime() - 91 * 86400_000); return Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from >= to ? null : { from, to }; };
  app.get("/api/desk/reports", wrap(async (req, res) => { const p = period(req); if (!p) return res.status(400).json({ error: "That period could not be read." }); res.json({ ...(await dashboard(req.staff.accountId, p.from, p.to, Math.max(1, Math.min(60, Number(req.query.comeBackDays) || 7)))), review: await sampleScores(req.staff) }); }));
  // How many people are needed, and when. The business gives its own handling time and target; nothing is assumed.
  app.get("/api/desk/reports/staffing", wrap(async (req, res) => { const input = staffingInput(req.query as Record<string, unknown>); if ("why" in input) return res.status(400).json({ error: input.why }); res.json(await staffing(req.staff.accountId, input)); }));
  app.get("/api/desk/reports/times", wrap(async (req, res) => { const p = period(req); if (!p) return res.status(400).json({ error: "That period could not be read." }); const by = req.query.by === "team" ? "team" : req.query.by === "week" ? "week" : "channel"; res.json({ by, rows: await withAccount(req.staff.accountId, async (q) => timesBy(await ticketFacts(q, p.from, p.to), by, new Map((await q.query<{ id: number; name: string }>(`SELECT id, name FROM teams`)).rows.map((t) => [t.id, t.name])))) }); }));
  app.get("/api/desk/reports/repeat-contacts", wrap(async (req, res) => { const p = period(req); if (!p) return res.status(400).json({ error: "That period could not be read." }); res.json(await withAccount(req.staff.accountId, (q) => repeatContacts(q, p.from, p.to))); }));
  app.get("/api/desk/export/events.csv", wrap(async (req, res) => { const p = period(req); if (!p) return res.status(400).json({ error: "That period could not be read." }); res.set("Content-Type", "text/csv; charset=utf-8").set("Content-Disposition", 'attachment; filename="inbox-events.csv"').send(await withAccount(req.staff.accountId, (q) => eventExport(q, p.from, p.to))); }));
  app.get("/api/desk/review-samples", wrap(async (req, res) => res.json({ samples: await listSamples(req.staff), scores: await sampleScores(req.staff) })));
  app.post("/api/desk/review-samples", wrap(async (req, res) => res.json(await sampleAnswers(req.staff, req.body?.count))));
  app.post("/api/desk/review-samples/:id", wrap(async (req, res) => res.json(await scoreSample(req.staff, idOf(req), String(req.body?.verdict ?? ""), String(req.body?.note ?? "")))));
  app.get("/api/desk/audit/verify", wrap(async (req, res) => res.json(await verifyAudit(req.staff.accountId))));
  app.get("/api/desk/audit/export", wrap(async (req, res) => { const out = await exportAudit(req.staff.accountId); await audit(req.staff.accountId, { kind: "person", userId: req.staff.userId }, "audit_exported", null, { rows: out.rows.length }); res.set("Content-Disposition", 'attachment; filename="inbox-audit.json"').json(out); }));
  app.get("/api/desk/retention", wrap(async (req, res) => res.json({ days: (await withAccount(req.staff.accountId, (q) => q.query<{ retention_days: number | null }>(`SELECT retention_days FROM account_settings LIMIT 1`))).rows[0]?.retention_days ?? null })));
  app.post("/api/desk/retention", wrap(async (req, res) => { const out = await saveRetention(req.staff, req.body?.days); res.json(req.body?.runNow === true && out.ok ? { ...out, ran: await applyRetention(req.staff.accountId, new Date()) } : out); }));
  app.get("/api/desk/erasures", wrap(async (req, res) => res.json({ erasures: await listErasures(req.staff) })));
  app.post("/api/desk/erasures/:id/restore", wrap(async (req, res) => res.json(await restoreErased(req.staff, idOf(req)))));
  app.get("/api/desk/customers/:id/export", wrap(async (req, res) => { const out = await exportPerson(req.staff, idOf(req)); if (!out) return res.status(404).json({ error: "There is no such customer." }); res.set("Content-Disposition", `attachment; filename="customer-${idOf(req)}.json"`).json(out); }));
  app.post("/api/desk/customers/:id/erase", wrap(async (req, res) => { if (req.body?.confirm !== "delete") return res.json({ ok: false, why: 'To delete everything about this person, send confirm: "delete". It cannot be undone.' }); res.json(await erasePerson(req.staff, idOf(req))); }));
  app.get("/api/desk/audit", wrap(async (req, res) => res.json({ audit: await auditFor(req.staff.accountId) })));
  app.get("/api/desk/outbox", wrap(async (req, res) => res.json({ outbox: (await withAccount(req.staff.accountId, (q) => q.query(`SELECT id, channel, recipient, subject, body, carrier, created_at FROM outbox ORDER BY id DESC LIMIT 100`))).rows })));
  app.get("/api/desk/alerts", wrap(async (req, res) => res.json({ alerts: (await withAccount(req.staff.accountId, (q) => q.query(`SELECT id, kind, body, conversation_id, seen, created_at FROM alerts ORDER BY id DESC LIMIT 50`))).rows })));
  app.get("/api/desk/customers", wrap(async (req, res) => res.json({ customers: await listCustomers(req.staff) })));
}
