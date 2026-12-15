// What one session has already done, and the two rules that depend on it:
// record_finding stops after two corrections, and update_crm_loss_reason needs an
// accepted finding that disagrees with the CRM. Pure functions on a plain object;
// agent/lib/state.ts keeps that object in eve's per-session state.
// No eve imports, so tests/session.test.ts runs them without a model.

import { normalizeOpportunityId, normalizeText } from "./rules.ts";
import type { LossReason } from "./types.ts";

/** The first attempt plus two corrections. The next call for that deal is refused. */
export const MAX_REFUSED_FINDINGS = 3;

export interface AcceptedFinding {
  primaryReason: LossReason;
  writeBackNeeded: boolean;
}

export interface SessionLedger {
  /** Per deal: the call ids of record_finding calls that code refused. */
  refusedCalls: Record<string, string[]>;
  /** Per deal: the latest finding record_finding accepted. */
  accepted: Record<string, AcceptedFinding>;
}

export function emptyLedger(): SessionLedger {
  return { refusedCalls: {}, accepted: {} };
}

/** One key per deal, however the model typed the id. */
export function dealKey(opportunityId: string): string {
  return normalizeOpportunityId(opportunityId) ?? normalizeText(opportunityId).toUpperCase();
}

/** Note a refused record_finding call. The same call id counts once (a replayed step). */
export function withRefusal(ledger: SessionLedger, opportunityId: string, callId: string): SessionLedger {
  const key = dealKey(opportunityId);
  const calls = ledger.refusedCalls[key] ?? [];
  if (calls.includes(callId)) return ledger;
  return { ...ledger, refusedCalls: { ...ledger.refusedCalls, [key]: [...calls, callId] } };
}

/** Note an accepted finding. A later accepted finding for the same deal replaces it. */
export function withAccepted(ledger: SessionLedger, opportunityId: string, finding: AcceptedFinding): SessionLedger {
  const key = dealKey(opportunityId);
  return {
    ...ledger,
    accepted: {
      ...ledger.accepted,
      [key]: { primaryReason: finding.primaryReason, writeBackNeeded: finding.writeBackNeeded },
    },
  };
}

/**
 * Why record_finding may not run again for this deal, or null when it may.
 * After MAX_REFUSED_FINDINGS refusals the agent must stop and report.
 */
export function findingStop(ledger: SessionLedger, opportunityId: string): string | null {
  const key = dealKey(opportunityId);
  const refused = ledger.refusedCalls[key]?.length ?? 0;
  if (refused < MAX_REFUSED_FINDINGS) return null;
  return (
    `record_finding has refused ${refused} findings for ${key}: the first attempt and two corrections. ` +
    "Do not call it again. Stop and tell the user which quotes failed and why."
  );
}

/**
 * Why update_crm_loss_reason may not be asked for, or null when it may: this
 * session must hold an accepted finding for the deal that disagrees with the
 * CRM, and the new reason must be that finding's reason.
 */
export function updateNeedsFinding(ledger: SessionLedger, opportunityId: string, newReason: LossReason): string | null {
  const key = dealKey(opportunityId);
  const finding = ledger.accepted[key];
  if (finding === undefined) {
    return `No finding for ${key} has been accepted in this session. Call record_finding first.`;
  }
  if (!finding.writeBackNeeded) {
    return `The accepted finding for ${key} agrees with the CRM. There is nothing to correct.`;
  }
  if (finding.primaryReason !== newReason) {
    return (
      `The accepted finding for ${key} says "${finding.primaryReason}", not "${newReason}". ` +
      "The CRM can only be changed to the reason of the accepted finding."
    );
  }
  return null;
}
