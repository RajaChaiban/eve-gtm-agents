import { defineTool } from "eve/tools";
import { z } from "zod";
import { evidenceSchema, opportunityIdSchema } from "../lib/schemas.ts";
import { getDealDataProvider } from "../lib/providers.ts";
import { NEXT_STEP, validateFinding } from "../lib/rules.ts";
import { findingStop, MAX_REFUSED_FINDINGS, withAccepted, withRefusal } from "../lib/session.ts";
import { ledgerState, readLedger, updateLedger } from "../lib/state.ts";
import { LOSS_REASONS } from "../lib/types.ts";

const stopInput = z.object({ opportunityId: z.string() });

export default defineTool({
  description:
    "Check and return the finding on why a closed-lost deal was really lost. Give the evidence " +
    "quotes first, then the primary reason, then whether it agrees with the CRM, then one lesson. " +
    "The tool checks that every quote appears word for word in the source it cites and refuses " +
    "the finding otherwise; if it returns accepted: false, fix what `problems` lists and call it " +
    `again. After ${MAX_REFUSED_FINDINGS} refusals for one deal (the first attempt and two corrections) ` +
    "code refuses every further call for that deal: stop and say which quotes failed. An accepted " +
    "finding is returned to you, not saved anywhere: report it in your answer.",
  // Key order is deliberate: the model writes the evidence before the reason,
  // so the reason follows from the quotes instead of being justified afterwards.
  inputSchema: z.object({
    opportunityId: opportunityIdSchema,
    evidence: evidenceSchema,
    primaryReason: z
      .enum(LOSS_REASONS)
      .describe("The one reason the evidence supports best. Decide this after the quotes."),
    agreesWithCrm: z
      .boolean()
      .describe("true only when primaryReason is the same value as the CRM loss reason. Code checks it."),
    lesson: z
      .string()
      .min(1)
      .describe("One sentence a sales team could act on next time. Specific to this deal."),
  }),
  // No person is ever asked here. The policy only stops the agent after the first
  // attempt and two corrections were refused for a deal; it runs even when an eval
  // replaces execute with a stub, so the cap holds there too.
  approval: (ctx) => {
    const input = stopInput.safeParse(ctx.toolInput);
    const ledger = readLedger();
    if (!input.success || ledger === null) return "not-applicable";
    const stop = findingStop(ledger, input.data.opportunityId);
    return stop === null ? "not-applicable" : { type: "denied" as const, reason: `Refused by code. ${stop}` };
  },
  async execute({ opportunityId, evidence, primaryReason, agreesWithCrm, lesson }, ctx) {
    // Checked again here, from the ledger this session keeps (see lib/session.ts).
    const stop = findingStop(ledgerState.get(), opportunityId);
    if (stop !== null) return { accepted: false as const, stopped: true as const, problems: [stop] };
    const refuse = (problems: string[]) => {
      updateLedger((ledger) => withRefusal(ledger, opportunityId, ctx.callId));
      return { accepted: false as const, problems, allowedReasons: LOSS_REASONS };
    };

    const deal = await getDealDataProvider().getDeal(opportunityId);
    if (deal === null) return refuse([`There is no opportunity "${opportunityId}".`]);
    const check = validateFinding({ evidence, primaryReason, agreesWithCrm, lesson }, deal);
    if (!check.ok) return refuse(check.problems);
    updateLedger((ledger) =>
      withAccepted(ledger, deal.id, { primaryReason, writeBackNeeded: check.writeBackNeeded }),
    );
    return {
      accepted: true as const,
      opportunityId: deal.id,
      account: deal.account,
      evidence,
      crmLossReason: deal.crmLossReason,
      primaryReason,
      agreesWithCrm: check.agreesWithCrm,
      lesson,
      writeBackNeeded: check.writeBackNeeded,
      nextStep: check.writeBackNeeded ? NEXT_STEP.disagrees : NEXT_STEP.agrees,
    };
  },
});
