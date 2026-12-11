import { defineTool } from "eve/tools";
import { z } from "zod";
import {
  METRIC_DEFINITIONS,
  money,
  STALLED_DEFAULT_DAYS,
  STALLED_MAX_DAYS,
  STALLED_MIN_DAYS,
  stalledDeals,
} from "../lib/metrics.ts";
import { getPipelineDataProvider } from "../lib/providers.ts";
import { scopeOpportunities } from "../lib/query.ts";
import { ownerField, segmentField } from "../lib/schemas.ts";

export default defineTool({
  description:
    "List open opportunities with no logged activity in the last N days, longest idle first, with " +
    "days since activity, the total amount at risk, the definition and the as-of date. Deals with " +
    "no activity ever are measured from their created date. Optionally narrow to one owner or segment. " +
    "If it returns accepted: false, fix the input using the values it lists.",
  inputSchema: z.object({
    days: z
      .number()
      .int()
      .min(STALLED_MIN_DAYS)
      .max(STALLED_MAX_DAYS)
      .optional()
      .describe(`N. Default ${STALLED_DEFAULT_DAYS}. Use the number the user gave.`),
    owner: ownerField.optional().describe("One owner. Omit for the whole team."),
    segment: segmentField.optional(),
  }),
  async execute({ days, owner, segment }) {
    const provider = getPipelineDataProvider();
    const asOf = await provider.asOfDate();
    const scope = scopeOpportunities(await provider.listOpportunities(), owner, segment);
    if (!scope.ok) {
      return { accepted: false as const, problem: scope.problem, allowedOwners: scope.allowedOwners };
    }

    const threshold = days ?? STALLED_DEFAULT_DAYS;
    const deals = stalledDeals(scope.opps, asOf, threshold);
    return {
      accepted: true as const,
      asOf,
      definition: METRIC_DEFINITIONS.stalled_deals,
      days: threshold,
      scope: { owner: scope.owner ?? "whole team", segment: segment ?? "all segments" },
      dealCount: deals.length,
      totalAmount: money(deals.reduce((sum, deal) => sum + deal.amount, 0)),
      deals,
    };
  },
});
