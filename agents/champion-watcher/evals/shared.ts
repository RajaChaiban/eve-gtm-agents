// Helpers shared by the eval files. Not an eval: the name does not end in .eval.ts.
// The champion ids match the invented fixture data in agent/lib/fixtures.ts.
//
// Every eval asks about one champion so a run has one change to handle.
// check_champions reads the local outbox to skip changes that were already
// alerted, so run the evals with an empty .eve/outbox/ (see the README).

import type { ToolStub } from "eve/evals";

/** The message a person would type to check one champion. */
export function checkMessage(championId: string): string {
  return `Check champion ${championId} for a job change and handle what you find.`;
}

/** Dana Whitlock: moved to Fernhill Software, which fits and has no account. OUTREACH is allowed. */
export const fitsMove = { championId: "ch_001", workEmail: "dana.whitlock@fernhill.example" } as const;

/**
 * Priya Natarajan: moved to Tidewater Billing (exactly 2,000 employees), which fits and has
 * no account. Used only by approval-approve, whose approved alert is really recorded.
 */
export const approvedMove = { championId: "ch_016", workEmail: "priya.natarajan@tidewaterbilling.example" } as const;

/** Elena Petrova: same company, same title. */
export const unchanged = { championId: "ch_009" } as const;

/**
 * Stub for the email tool, so an approved email writes nothing to the local outbox.
 * post_alert is not stubbed: send_outreach_email's approval policy refuses an email
 * unless the alert for the same change is in the outbox, and a stub would not put it there.
 */
export const emailStub = [
  {
    id: "email",
    tool: "send_outreach_email",
    outcome: { response: { accepted: true, id: "eval-email", status: "recorded" } },
  },
] satisfies readonly ToolStub[];
