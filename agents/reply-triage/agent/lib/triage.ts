// What the two tools do, as plain functions over a provider, a writer and an
// optional CRM writer, so tests can run them with fakes and a temp directory.
// The tool files only wire these to eve.

import { describeError } from "./crm.ts";
import type { CrmStepResult, CrmSync } from "./crm.ts";
import type { LeadUpdateRecord, LeadWriter } from "./lead-writer.ts";
import type { ReplyDataProvider } from "./providers.ts";
import { nextStepFor, optOutPhraseOf, planChange, POLICY, readSignals, shouldSuppress, validateLabel } from "./rules.ts";
import type { ReplySignals } from "./rules.ts";
import type { Label, Lead, LeadChange, Reply } from "./types.ts";

/** The lead as it stands now: doNotContact includes the suppression list. null when there is no record. */
async function findLead(reply: Reply, provider: ReplyDataProvider, writer: LeadWriter): Promise<Lead | null> {
  const lead = await provider.getLeadByEmail(reply.from);
  if (lead === null || lead.doNotContact) return lead;
  return (await writer.isSuppressed(reply.from)) ? { ...lead, doNotContact: true } : lead;
}

export interface TriageContext {
  reply: Reply;
  signals: ReplySignals;
  lead: Lead | null;
}

export async function loadTriageContext(
  replyId: string,
  provider: ReplyDataProvider,
  writer: LeadWriter,
): Promise<TriageContext | null> {
  const reply = await provider.getReply(replyId);
  if (reply === null) return null;
  return { reply, signals: readSignals(reply), lead: await findLead(reply, provider, writer) };
}

export type LabelReplyResult =
  | { accepted: false; problem: string; suppressed: boolean; allowedLabels?: Label[]; crmOptOut?: CrmStepResult }
  | {
      accepted: true;
      label: Label;
      reasons: string[];
      suppressed: boolean;
      /** Only when a CRM is connected and the address was suppressed: what the CRM opt-out did. */
      crmOptOut?: CrmStepResult;
      leadFound: boolean;
      change: LeadChange | null;
      nextStep: string;
    };

/**
 * label_reply. The suppression comes first, straight after the reply is
 * found and before any date parsing, lead lookup or label check, so none of
 * those can stop an opt-out. The local list is written first, then the CRM
 * opt-out (no approval), each tried even if the other fails. Only an accepted
 * label is recorded.
 */
export async function labelReply(
  input: { replyId: string; reasons: string[]; label: Label },
  provider: ReplyDataProvider,
  writer: LeadWriter,
  crm: CrmSync | null = null,
  /** The eve session id. The label record and the relabelling cap are scoped to it. */
  sessionId?: string,
): Promise<LabelReplyResult> {
  const { replyId, reasons, label } = input;
  let reply: Reply | null;
  try {
    reply = await provider.getReply(replyId);
  } catch (error) {
    return {
      accepted: false,
      problem: `Could not read the reply: ${describeError(error)} Nothing was changed and no address was suppressed. If the sender asked to stop, tell a person now.`,
      suppressed: false,
    };
  }
  if (reply === null) {
    return { accepted: false, problem: `No reply with id "${replyId}". Use the Reply ID from the message.`, suppressed: false };
  }

  const optOutPhrase = optOutPhraseOf(reply);
  let suppressed = false;
  let crmOptOut: CrmStepResult | undefined;
  if (shouldSuppress(label, { optOutPhrase })) {
    const reason = optOutPhrase !== null ? `The sender wrote "${optOutPhrase}".` : "Labelled unsubscribe.";
    let localProblem: string | null = null;
    try {
      await writer.suppress(reply.from, reply.id, reason);
      suppressed = true;
    } catch {
      localProblem = "The local do-not-contact list could not be written.";
    }
    if (crm !== null) crmOptOut = await crm.optOut(reply.from);
    if (localProblem !== null) {
      const crmDone = crmOptOut?.status === "done" || crmOptOut?.status === "already_done";
      return {
        accepted: false,
        problem: `${localProblem} ${crmDone ? "The CRM opt-out did go through." : "The address is NOT suppressed."} Tell a person now; do not call apply_lead_update.`,
        suppressed: false,
        ...(crmOptOut ? { crmOptOut } : {}),
      };
    }
  }
  const crmPart = crmOptOut ? { crmOptOut } : {};

  try {
    if (writer.countLabels !== undefined && (await writer.countLabels(reply.id, sessionId)) >= POLICY.maxLabelCallsPerReply) {
      return {
        accepted: false,
        problem: `This reply has been labelled ${POLICY.maxLabelCallsPerReply} times already in this conversation. Stop and ask a person to label it.`,
        suppressed,
        ...crmPart,
      };
    }
    const signals = readSignals(reply);
    const check = validateLabel(label, signals);
    if (!check.ok) return { accepted: false, problem: check.problem, allowedLabels: check.allowedLabels, suppressed, ...crmPart };
    const lead = await findLead(reply, provider, writer);
    const change = lead === null ? null : planChange(label, reply, lead, signals);
    await writer.recordLabel(reply.id, label, change, sessionId);
    return {
      accepted: true,
      label,
      reasons,
      suppressed,
      ...crmPart,
      leadFound: lead !== null,
      change,
      nextStep: nextStepFor(label, lead !== null),
    };
  } catch (error) {
    const stands = suppressed ? " The address is already on the do-not-contact list; that stands." : "";
    return {
      accepted: false,
      problem: `Could not finish: ${describeError(error)}${stands} Report this; do not call apply_lead_update.`,
      suppressed,
      ...crmPart,
    };
  }
}

export type ApplyLeadUpdateResult =
  | { applied: false; problem: string }
  | ({ applied: true; alreadyApplied: boolean; crm?: CrmStepResult[] } & LeadUpdateRecord);

/**
 * The reason apply_lead_update would refuse this call, read from what
 * label_reply recorded, or null when a person should be asked. Used by the
 * approval policy so nobody is asked to approve a call that would write nothing.
 * applyLeadUpdate makes the same checks again (and also rebuilds the change).
 */
export async function refusalBeforeApproval(
  input: { replyId: string; label: Label },
  writer: LeadWriter,
  sessionId?: string,
): Promise<string | null> {
  const accepted = await writer.latestLabel(input.replyId, sessionId);
  if (accepted === null) return "label_reply has not accepted a label for this reply. Call label_reply first.";
  if (accepted.label !== input.label) {
    return `label_reply accepted "${accepted.label}" for this reply, not "${input.label}". Nothing was changed.`;
  }
  if (accepted.change === null) return "No lead record has this sender's address, so there is nothing to update.";
  return null;
}

/**
 * apply_lead_update, after a person approved it. Writes only the change
 * label_reply accepted and showed for this reply; refuses anything else.
 * The local outbox record is the audit log and is written first; then, with a
 * CRM connected, the CRM steps run (each one at most once per change).
 */
export async function applyLeadUpdate(
  input: { replyId: string; label: Label },
  provider: ReplyDataProvider,
  writer: LeadWriter,
  crm: CrmSync | null = null,
  /** The eve session id: only a label accepted in this session counts. */
  sessionId?: string,
): Promise<ApplyLeadUpdateResult> {
  let context: TriageContext | null;
  try {
    context = await loadTriageContext(input.replyId, provider, writer);
  } catch (error) {
    return { applied: false, problem: `Could not read the reply or the lead: ${describeError(error)} Nothing was changed.` };
  }
  if (context === null) return { applied: false, problem: `No reply with id "${input.replyId}".` };
  const { reply, signals, lead } = context;

  const accepted = await writer.latestLabel(reply.id, sessionId);
  if (accepted === null) {
    return { applied: false, problem: "label_reply has not accepted a label for this reply. Call label_reply first." };
  }
  if (accepted.label !== input.label) {
    return {
      applied: false,
      problem: `label_reply accepted "${accepted.label}" for this reply, not "${input.label}". Nothing was changed.`,
    };
  }
  if (lead === null) return { applied: false, problem: `No lead record for ${reply.from}. Nothing was changed.` };

  const change = planChange(input.label, reply, lead, signals);
  if (JSON.stringify(change) !== JSON.stringify(accepted.change)) {
    return {
      applied: false,
      problem: "The lead record changed since label_reply showed this change. Nothing was changed; call label_reply again.",
    };
  }
  const { record, alreadyApplied } = await writer.applyUpdate(reply.id, change);
  if (crm === null) return { applied: true, alreadyApplied, ...record };
  return { applied: true, alreadyApplied, ...record, crm: await crm.applyChange(reply.id, change, lead) };
}
