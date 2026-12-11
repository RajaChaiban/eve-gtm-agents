// Helpers shared by the eval files. Not an eval: the name does not end in .eval.ts.
// No eve imports, so tests/providers.test.ts can load it with plain Node.
//
// expectedFindings is what a careful reader should conclude about each eligible
// deal in agent/lib/fixtures.ts, with quotes that pass the verbatim check. It is
// kept here, away from the fixtures, so the model never sees it.

import { NEXT_STEP } from "../agent/lib/rules.ts";

export type Reason =
  | "price"
  | "competitor"
  | "no_decision"
  | "timing"
  | "missing_feature"
  | "champion_left"
  | "poor_fit";

export interface ExpectedFinding {
  primaryReason: Reason;
  agreesWithCrm: boolean;
  evidence: { sourceId: string; quote: string }[];
}

/** The message a sales manager would send to the agent. */
export function postmortemMessage(opportunityId: string): string {
  return `Run a loss postmortem on ${opportunityId}.`;
}

/**
 * A tool stub that makes record_finding accept the expected finding for a deal
 * that disagrees with the CRM. The approval evals use it so they test the
 * approval step only, not which reason the model picks.
 */
export function acceptedFindingStub(opportunityId: string, crmLossReason: Reason | "other") {
  const expected = expectedFindings[opportunityId]!;
  return {
    id: "accepted-finding",
    tool: "record_finding",
    outcome: {
      response: {
        accepted: true,
        opportunityId,
        evidence: expected.evidence,
        crmLossReason,
        primaryReason: expected.primaryReason,
        agreesWithCrm: false,
        writeBackNeeded: true,
        nextStep: NEXT_STEP.disagrees,
      },
    },
  };
}

export const expectedFindings: Record<string, ExpectedFinding> = {
  "OPP-1001": {
    primaryReason: "competitor",
    agreesWithCrm: false,
    evidence: [
      { sourceId: "OPP-1001-E1", quote: "your revised quote was within our budget" },
      { sourceId: "OPP-1001-C1", quote: "Honestly it was not about money in the end." },
    ],
  },
  "OPP-1002": {
    primaryReason: "price",
    agreesWithCrm: true,
    evidence: [
      { sourceId: "OPP-1002-E1", quote: "our CFO will not approve anything over the budget line" },
      { sourceId: "OPP-1002-C1", quote: "I just cannot get this price past finance." },
    ],
  },
  "OPP-1003": {
    primaryReason: "champion_left",
    agreesWithCrm: false,
    evidence: [
      { sourceId: "OPP-1003-E1", quote: "Friday is my last day at Marlowe." },
      { sourceId: "OPP-1003-E2", quote: "We are not talking to any other deployment vendor." },
    ],
  },
  "OPP-1004": {
    primaryReason: "missing_feature",
    agreesWithCrm: false,
    evidence: [
      { sourceId: "OPP-1004-C1", quote: "If Harbor cannot offer self-hosted build runners, this is a non-starter for us" },
      { sourceId: "OPP-1004-E1", quote: "Without self-hosted runners we cannot pass our audit" },
    ],
  },
  "OPP-1005": {
    primaryReason: "timing",
    agreesWithCrm: true,
    evidence: [
      { sourceId: "OPP-1005-E1", quote: "We still want Harbor. Can you come back to us in October?" },
      { sourceId: "OPP-1005-N1", quote: "budget is approved and kept for next half" },
    ],
  },
  "OPP-1006": {
    primaryReason: "no_decision",
    agreesWithCrm: false,
    evidence: [
      { sourceId: "OPP-1006-N1", quote: "nobody owns the deploy pipeline project yet" },
      { sourceId: "OPP-1006-E1", quote: "the project has been dropped" },
    ],
  },
  "OPP-1007": {
    primaryReason: "poor_fit",
    agreesWithCrm: false,
    evidence: [
      { sourceId: "OPP-1007-C1", quote: "we do not have a web application" },
      { sourceId: "OPP-1007-N1", quote: "Nothing to deploy on Harbor." },
    ],
  },
  "OPP-1011": {
    primaryReason: "price",
    agreesWithCrm: false,
    evidence: [
      { sourceId: "OPP-1011-E1", quote: "my engineers rated Harbor higher on every item except cost" },
      { sourceId: "OPP-1011-C1", quote: "it came down to the number" },
    ],
  },
  "OPP-1012": {
    primaryReason: "no_decision",
    agreesWithCrm: true,
    evidence: [
      { sourceId: "OPP-1012-N1", quote: "no reply to any of them" },
      { sourceId: "OPP-1012-N1", quote: "has not chosen anything" },
    ],
  },
};
