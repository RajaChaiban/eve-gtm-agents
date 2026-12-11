import { defineTool } from "eve/tools";
import { z } from "zod";
import { resolvePeriod } from "../lib/dates.ts";
import { METRIC_DEFINITIONS, openPipeline, weightedPipeline, winRate } from "../lib/metrics.ts";
import { getPipelineDataProvider } from "../lib/providers.ts";
import { scopeOpportunities } from "../lib/query.ts";
import { ownerField, periodField, segmentField } from "../lib/schemas.ts";
import { METRICS } from "../lib/types.ts";

export default defineTool({
  description:
    "Compute one of Harbor's official pipeline metrics: open_pipeline, weighted_pipeline (amount x " +
    "stage probability) or win_rate. The definition is fixed in code and returned with the number, " +
    "together with the as-of date. Optionally narrow to one owner, one segment, or a named period " +
    "of close dates. If it returns accepted: false, fix the input using the values it lists.",
  inputSchema: z.object({
    metric: z.enum(METRICS),
    owner: ownerField.optional().describe("One owner. Omit for the whole team."),
    segment: segmentField.optional(),
    closePeriod: periodField
      .optional()
      .describe("Only opportunities whose close date falls in this period. Default all_time."),
  }),
  async execute({ metric, owner, segment, closePeriod }) {
    const provider = getPipelineDataProvider();
    const asOf = await provider.asOfDate();
    const scope = scopeOpportunities(await provider.listOpportunities(), owner, segment);
    if (!scope.ok) {
      return { accepted: false as const, problem: scope.problem, allowedOwners: scope.allowedOwners };
    }

    const period = closePeriod ?? "all_time";
    const range = resolvePeriod(period, asOf);
    const closeRange = period === "all_time" ? undefined : range;
    const base = {
      accepted: true as const,
      metric,
      asOf,
      definition: METRIC_DEFINITIONS[metric],
      scope: { owner: scope.owner ?? "whole team", segment: segment ?? "all segments", closePeriod: period, ...range },
    };

    if (metric === "open_pipeline") {
      const total = openPipeline(scope.opps, closeRange);
      return { ...base, unit: "USD", value: total.amount, dealCount: total.dealCount };
    }
    if (metric === "weighted_pipeline") {
      const weighted = weightedPipeline(scope.opps, closeRange);
      return {
        ...base,
        unit: "USD",
        value: weighted.weightedAmount,
        unweightedAmount: weighted.amount,
        dealCount: weighted.dealCount,
        byStage: weighted.byStage,
      };
    }
    const rate = winRate(scope.opps, closeRange);
    return {
      ...base,
      unit: "ratio (0 to 1)",
      value: rate.rate,
      won: rate.won,
      lost: rate.lost,
      zeroAmountLost: rate.zeroAmountLost,
      note: rate.rate === null ? "No opportunities closed in this scope, so there is no win rate." : undefined,
    };
  },
});
