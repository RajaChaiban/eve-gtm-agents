import { defineTool } from "eve/tools";
import { z } from "zod";
import { opportunityIdSchema } from "../lib/schemas.ts";
import { getDealDataProvider } from "../lib/providers.ts";
import { dealEligibility, LIMITS } from "../lib/rules.ts";
import { LOSS_REASONS } from "../lib/types.ts";

export default defineTool({
  description:
    "Read one opportunity from the CRM: its stage, the loss reason the rep picked, and every " +
    "note, email and call snippet attached to it. Call this first, once per deal. " +
    "`rules.eligible` is computed in code: when it is false, no finding can be recorded.",
  inputSchema: z.object({ opportunityId: opportunityIdSchema }),
  async execute({ opportunityId }) {
    const deal = await getDealDataProvider().getDeal(opportunityId);
    if (deal === null) return { found: false as const, opportunityId };
    return {
      found: true as const,
      deal,
      rules: {
        ...dealEligibility(deal),
        allowedReasons: LOSS_REASONS,
        quoteLimits: LIMITS,
      },
    };
  },
});
