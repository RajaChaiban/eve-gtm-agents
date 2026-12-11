import { defineTool } from "eve/tools";
import { z } from "zod";
import { evidenceSchema, opportunityIdSchema } from "../lib/schemas.ts";
import { getDealDataProvider } from "../lib/providers.ts";
import { NEXT_STEP, validateFinding } from "../lib/rules.ts";
import { LOSS_REASONS } from "../lib/types.ts";

export default defineTool({
  description:
    "Check and return the finding on why a closed-lost deal was really lost. Give the evidence " +
    "quotes first, then the primary reason, then whether it agrees with the CRM, then one lesson. " +
    "The tool checks that every quote appears word for word in the source it cites and refuses " +
    "the finding otherwise; if it returns accepted: false, fix what `problems` lists and call it " +
    "again. An accepted finding is returned to you, not saved anywhere: report it in your answer.",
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
  async execute({ opportunityId, evidence, primaryReason, agreesWithCrm, lesson }) {
    const deal = await getDealDataProvider().getDeal(opportunityId);
    if (deal === null) {
      return {
        accepted: false as const,
        problems: [`There is no opportunity "${opportunityId}".`],
        allowedReasons: LOSS_REASONS,
      };
    }
    const check = validateFinding({ evidence, primaryReason, agreesWithCrm, lesson }, deal);
    if (!check.ok) {
      return { accepted: false as const, problems: check.problems, allowedReasons: LOSS_REASONS };
    }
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
