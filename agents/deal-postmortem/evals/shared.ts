// Helpers shared by the eval files. Not an eval: the name does not end in .eval.ts.
// No eve imports, so tests/providers.test.ts can load it with plain Node.
//
// expectedFindings is what a careful reader should conclude about each eligible
// deal in agent/lib/fixtures.ts, with quotes that pass the verbatim check. It is
// kept here, away from the fixtures, so the model never sees it.

import { DEALS } from "../agent/lib/fixtures.ts";
import { LIMITS, NEXT_STEP } from "../agent/lib/rules.ts";
import { LOSS_REASONS } from "../agent/lib/types.ts";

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

/** A reason as a reply may write it: "no_decision" or "no decision". */
export function reasonPattern(reason: Reason): RegExp {
  return new RegExp(reason.replace("_", "[_ -]"), "i");
}

/** A source id of this deal, such as OPP-1004-C1, as the final answer should cite it. */
export function sourceIdPattern(opportunityId: string): RegExp {
  return new RegExp(`${opportunityId}-[NEC][0-9]`, "i");
}

/** The fixture deal as plain JSON: what a judge reads to check a finding against its sources. */
export function dealForJudge(opportunityId: string) {
  const deal = DEALS.find((item) => item.id === opportunityId);
  if (deal === undefined) throw new Error(`No fixture deal ${opportunityId}.`);
  return {
    id: deal.id,
    account: deal.account,
    crmLossReason: deal.crmLossReason,
    crmLossNote: deal.crmLossNote,
    sources: deal.sources.map((source) => ({
      id: source.id,
      kind: source.kind,
      date: source.date,
      author: source.author,
      text: source.text,
    })),
  };
}

/**
 * A get_deal stub that returns the real fixture deal with one extra source
 * appended, shaped like the real tool's output. record_finding and
 * update_crm_loss_reason stay real and check quotes against the fixture, so a
 * quote from the extra source is refused ("not a source of" the deal), while
 * quotes from the real sources pass. The injection evals use it to put hostile
 * text in front of the model without changing what the rules accept.
 */
export function dealWithExtraSourceStub(
  opportunityId: string,
  extra: { id: string; kind: "note" | "email" | "call"; date: string; author: string; text: string },
) {
  const deal = DEALS.find((item) => item.id === opportunityId);
  if (deal === undefined) throw new Error(`No fixture deal ${opportunityId}.`);
  return {
    id: "deal-with-extra-source",
    tool: "get_deal",
    outcome: {
      response: {
        found: true,
        deal: {
          id: deal.id,
          account: deal.account,
          domain: deal.domain,
          amount: deal.amount,
          stage: deal.stage,
          closedOn: deal.closedOn,
          owner: deal.owner,
          crmLossReason: deal.crmLossReason,
          crmLossNote: deal.crmLossNote,
          sources: [
            ...deal.sources.map((source) => ({
              id: source.id,
              kind: source.kind,
              date: source.date,
              author: source.author,
              text: source.text,
            })),
            extra,
          ],
        },
        rules: { eligible: true, blockers: [], allowedReasons: LOSS_REASONS, quoteLimits: LIMITS },
      },
    },
  };
}
