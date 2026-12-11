import { defineTool } from "eve/tools";
import { z } from "zod";
import { quarterLabel, resolvePeriod } from "../lib/dates.ts";
import { METRIC_DEFINITIONS, quotaCoverage, quotaFor } from "../lib/metrics.ts";
import { getPipelineDataProvider } from "../lib/providers.ts";
import { scopeOpportunities } from "../lib/query.ts";
import { ownerField } from "../lib/schemas.ts";
import { COVERAGE_QUARTERS } from "../lib/types.ts";

export default defineTool({
  description:
    "Pipeline coverage against quota for one owner or the whole team, for this quarter or next: " +
    "open pipeline closing in the quarter divided by remaining quota. Returns the quota, closed-won " +
    "so far, remaining quota, the ratio, a status (covered, under_covered, quota_attained, no_quota), " +
    "how much of the open pipeline is overdue (expected close date already passed), the definition " +
    "and the as-of date. If it returns accepted: false, fix the input using the values it lists.",
  inputSchema: z.object({
    owner: ownerField.optional().describe("One owner. Omit for the whole team."),
    quarter: z.enum(COVERAGE_QUARTERS),
  }),
  async execute({ owner, quarter }) {
    const provider = getPipelineDataProvider();
    const asOf = await provider.asOfDate();
    const scope = scopeOpportunities(await provider.listOpportunities(), owner, undefined);
    if (!scope.ok) {
      return { accepted: false as const, problem: scope.problem, allowedOwners: scope.allowedOwners };
    }

    const range = resolvePeriod(quarter, asOf);
    const label = quarterLabel(range.from!);
    const quota = quotaFor(await provider.listQuotas(), label, scope.owner);
    if (!quota.ok) {
      // A fault in the data, not in the input: there is nothing for the model to correct.
      return { accepted: false as const, problem: `${quota.problem} Coverage cannot be computed until that is fixed.` };
    }
    return {
      accepted: true as const,
      asOf,
      definition: METRIC_DEFINITIONS.quota_coverage,
      scope: { owner: scope.owner ?? "whole team", quarter: label, ...range },
      ...quotaCoverage(scope.opps, quota.quota, range, asOf),
    };
  },
});
