import { defineTool } from "eve/tools";
import { z } from "zod";
import { getPipelineDataProvider } from "../lib/providers.ts";
import {
  ownersOf,
  querySpecProblem,
  resolveDateFilter,
  resolveOwners,
  ROW_LIMIT_DEFAULT,
  ROW_LIMIT_MAX,
  runQuery,
} from "../lib/query.ts";
import type { QuerySpec } from "../lib/query.ts";
import { dateFilterField, ownerField, segmentField } from "../lib/schemas.ts";
import { AGGREGATES, GROUP_BYS, SORTS, STAGES, STATUSES } from "../lib/types.ts";

export default defineTool({
  description:
    "Read-only query over Harbor's opportunities: filter, group and aggregate. Use it for counts, " +
    "sums, breakdowns and lists that the metric tools do not cover. All set filters must match. " +
    "There is no SQL: choose groupBy and aggregate from the enums. For open pipeline, weighted " +
    "pipeline, win rate, quota coverage or stalled deals, use the metric tools instead so the " +
    "official definition is applied. A date filter takes a named period (resolved in code against " +
    "the as-of date) or from/to dates the user stated, not both. The result echoes every filter " +
    "applied. If it returns accepted: false, fix the input using what `problem` says.",
  inputSchema: z.object({
    status: z.enum(STATUSES).optional().describe("open = any open stage; closed = won or lost. Default any."),
    stages: z.array(z.enum(STAGES)).max(STAGES.length).optional().describe("Exact stages to keep."),
    owners: z.array(ownerField).max(10).optional(),
    segments: z.array(segmentField).max(3).optional(),
    closeDate: dateFilterField
      .optional()
      .describe("Close date: expected for open opportunities, actual for closed ones."),
    createdDate: dateFilterField.optional().describe("Date the opportunity was created."),
    lastActivityDate: dateFilterField
      .optional()
      .describe(
        "Date of the last logged activity. Opportunities with no activity ever never match, " +
          "even with period all_time (so all_time means: has any logged activity).",
      ),
    minAmount: z.number().min(0).optional().describe("Amount in US dollars, inclusive."),
    maxAmount: z.number().min(0).optional().describe("Amount in US dollars, inclusive."),
    groupBy: z.enum(GROUP_BYS).describe("Use none for a single total."),
    aggregate: z.enum(AGGREGATES).describe("Computed per group. Every group also reports its count."),
    listRows: z.boolean().optional().describe("Also return the matching opportunities themselves."),
    sortBy: z.enum(SORTS).optional().describe("Order of listed rows; needs listRows. Default amount_desc."),
    limit: z
      .number()
      .int()
      .min(1)
      .max(ROW_LIMIT_MAX)
      .optional()
      .describe(`Most rows to list; needs listRows. Default ${ROW_LIMIT_DEFAULT}.`),
  }),
  async execute(input) {
    const provider = getPipelineDataProvider();
    const asOf = await provider.asOfDate();
    const opps = await provider.listOpportunities();
    const allowedOwners = ownersOf(opps);

    const owners = resolveOwners(input.owners ?? [], allowedOwners);
    if (!owners.ok) {
      return {
        accepted: false as const,
        problem: `Unknown or ambiguous owner: ${owners.unknown.join(", ")}.`,
        allowedOwners,
      };
    }
    const closeDate = resolveDateFilter("closeDate", input.closeDate, asOf);
    if (!closeDate.ok) return { accepted: false as const, problem: closeDate.problem };
    const createdDate = resolveDateFilter("createdDate", input.createdDate, asOf);
    if (!createdDate.ok) return { accepted: false as const, problem: createdDate.problem };
    const lastActivityDate = resolveDateFilter("lastActivityDate", input.lastActivityDate, asOf);
    if (!lastActivityDate.ok) return { accepted: false as const, problem: lastActivityDate.problem };

    const spec: QuerySpec = {
      filters: {
        status: input.status,
        stages: input.stages,
        owners: owners.owners,
        segments: input.segments,
        closeDate: closeDate.range,
        createdDate: createdDate.range,
        lastActivityDate: lastActivityDate.range,
        minAmount: input.minAmount,
        maxAmount: input.maxAmount,
      },
      groupBy: input.groupBy,
      aggregate: input.aggregate,
      listRows: input.listRows,
      sortBy: input.sortBy,
      limit: input.limit,
    };
    const problem = querySpecProblem(spec);
    if (problem !== null) return { accepted: false as const, problem };

    const listOrAny = <T>(list: readonly T[] | undefined) => (list && list.length > 0 ? list : "any");
    return {
      accepted: true as const,
      asOf,
      definition:
        `Ad hoc query, not an official metric: ${input.aggregate} of opportunities grouped by ${input.groupBy}. ` +
        "Amounts are unweighted US dollars. Close date is the expected close date for open " +
        "opportunities and the actual close date for closed ones.",
      // Every filter as it was applied, so the answer can name them. "any" means not filtered.
      resolved: {
        status: input.status ?? "any",
        stages: listOrAny(input.stages),
        owners: listOrAny(owners.owners),
        segments: listOrAny(input.segments),
        closeDate: closeDate.range ?? "any",
        createdDate: createdDate.range ?? "any",
        lastActivityDate: lastActivityDate.range ?? "any",
        minAmount: input.minAmount ?? "any",
        maxAmount: input.maxAmount ?? "any",
      },
      totalOpportunities: opps.length,
      ...runQuery(opps, spec),
    };
  },
});
