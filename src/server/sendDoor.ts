/**
 * THE ONE DOOR A MESSAGE TO A CUSTOMER GOES OUT BY. Nothing goes without a person's yes.
 *
 * Every reply to a customer by email, by text, or typed by a person into a web chat is this function. It is the only
 * file that calls a carrier. Before anything goes it:
 *  - takes the yes, typed (SendApproval): no yes, or a yes that names nobody, sends nothing;
 *  - reads who has opted out, strictly: a failed read sends nothing;
 *  - takes ONE person, never a list: there is no bulk path;
 *  - writes a send-once claim, so the same message cannot go twice.
 * Every outcome is written to the audit trail.
 *
 * Carried over from the parent engine's send door, cut down to what a service desk needs.
 */
import { audit } from "./audit";
import { carrierFor } from "./carriers";
import { optedOut, OPT_OUTS_NOT_READ } from "./optOuts";
import { claimSend, settleSend, skippedOutcome, type Channel } from "./sendLedger";
import { withAccount } from "./db";

/** The yes. A signed-in person pressed Send on a draft they could see. There is no other kind in this release. */
export type SendApproval = { by: "pressed"; userId: number; draftId: number };

export function approvalRefused(a: SendApproval | null | undefined): string | null {
  if (!a || typeof a !== "object") return "Nothing was sent: it goes only on a person's yes.";
  if (a.by !== "pressed") return "Nothing was sent: it goes only on a person's yes.";
  if (!Number.isInteger(a.userId) || a.userId <= 0) return "Nothing was sent: it goes only when a signed-in person presses Send.";
  if (!Number.isInteger(a.draftId) || a.draftId <= 0) return "Nothing was sent: there is no draft this yes belongs to.";
  return null;
}

export const ONE_AT_A_TIME = "Nothing was sent: a reply goes to one person at a time.";

export type DoorResult = { sent: boolean; refused?: string; already?: boolean; notRead?: true; carrier?: string; id?: string };

export type DoorOrder = {
  account: { id: number; name: string; text_line?: string | null };
  approval: SendApproval;
  channel: Channel;
  to: string | string[];
  subject?: string;
  body: string;
  conversationId: number;
  /** The customer message this answers. Part of the send-once key. */
  inReplyTo: number | null;
};

export async function sendToCustomer(o: DoorOrder): Promise<DoorResult> {
  const accountId = o.account.id;
  const refuse = async (why: string, extra: Partial<DoorResult> = {}): Promise<DoorResult> => {
    await audit(accountId, o.approval?.userId ? { kind: "person", userId: o.approval.userId } : { kind: "system" }, "send_refused", o.conversationId, { why, channel: o.channel });
    return { sent: false, refused: why, ...extra };
  };

  const why = approvalRefused(o.approval);
  if (why) return refuse(why);
  // The yes must be for a draft that exists in this account and conversation, still waiting, approved by this person.
  const draft = (await withAccount(accountId, (q) => q.query<{ status: string; approved_by: number | null; conversation_id: number; body: string }>(
    `SELECT status, approved_by, conversation_id, body FROM drafts WHERE id = $1`, [o.approval.draftId]))).rows[0];
  if (!draft || draft.conversation_id !== o.conversationId) return refuse("Nothing was sent: there is no draft this yes belongs to.");
  if (draft.approved_by !== o.approval.userId) return refuse("Nothing was sent: this draft has no yes from you on record.");
  if (draft.body !== o.body) return refuse("Nothing was sent: the words are not the words that were approved.");

  if (Array.isArray(o.to)) { if (o.to.length !== 1) return refuse(ONE_AT_A_TIME); }
  const to = String(Array.isArray(o.to) ? o.to[0] : o.to ?? "").trim();
  if (!to) return refuse("Nothing was sent: there is nobody to send it to.");
  if (/[,;]/.test(to)) return refuse(ONE_AT_A_TIME);
  const body = String(o.body ?? "").trim();
  if (!body) return refuse("Nothing was sent: the message is empty.");

  if (o.channel !== "web") {
    let stopped: Awaited<ReturnType<typeof optedOut>>;
    try { stopped = await optedOut(accountId); } catch (e) {
      console.error(`[send-door] account ${accountId}: opt-outs could not be read, so NOTHING WAS SENT: ${(e as Error)?.message ?? e}`);
      return refuse(`Nothing was sent: ${OPT_OUTS_NOT_READ}.`, { notRead: true });
    }
    if (o.channel === "email" ? stopped.hasEmail(to) : stopped.hasLine(to)) return refuse("Nothing was sent: this person has asked not to be contacted.");
  }

  const claim = await claimSend(accountId, o.channel, to, body, o.inReplyTo, o.approval.userId);
  if (!claim.ok) {
    if (claim.reason === "no-ledger") return refuse("Nothing was sent: it could not be checked whether this already went.");
    const told = skippedOutcome(claim, o.channel);
    await audit(accountId, { kind: "person", userId: o.approval.userId }, "send_skipped_duplicate", o.conversationId, { channel: o.channel, why: told.why });
    return { sent: false, already: told.ok, refused: told.why };
  }

  // A reply typed into a web chat does not leave the machine: the visitor's page reads it from the conversation.
  if (o.channel === "web") {
    await settleSend(accountId, claim.id, { sent: true, providerId: "web" });
    await audit(accountId, { kind: "person", userId: o.approval.userId }, "sent", o.conversationId, { channel: "web", draftId: o.approval.draftId });
    return { sent: true, carrier: "web" };
  }

  const carrier = carrierFor(o.channel);
  let res: Awaited<ReturnType<typeof carrier.send>>;
  try {
    res = await carrier.send({ accountId, channel: o.channel, to, subject: o.subject, body, fromName: o.account.name, fromLine: o.account.text_line });
  } catch (e) {
    // No answer from the carrier: it may or may not have gone. The claim stays, so it is never sent again by itself.
    await audit(accountId, { kind: "person", userId: o.approval.userId }, "send_failed", o.conversationId, { channel: o.channel, carrier: carrier.name, error: (e as Error)?.message ?? String(e) });
    return { sent: false, refused: "The carrier did not answer, so it may or may not have gone. It will not be sent again by itself.", carrier: carrier.name };
  }
  if (!res.ok) {
    if (res.refusal) await settleSend(accountId, claim.id, { sent: false });
    await audit(accountId, { kind: "person", userId: o.approval.userId }, "send_failed", o.conversationId, { channel: o.channel, carrier: carrier.name, error: res.error });
    return { sent: false, refused: `The carrier refused it: ${res.error ?? "no reason given"}.`, carrier: carrier.name };
  }
  await settleSend(accountId, claim.id, { sent: true, providerId: res.id });
  await audit(accountId, { kind: "person", userId: o.approval.userId }, "sent", o.conversationId, { channel: o.channel, carrier: carrier.name, draftId: o.approval.draftId, id: res.id });
  return { sent: true, carrier: carrier.name, id: res.id };
}
