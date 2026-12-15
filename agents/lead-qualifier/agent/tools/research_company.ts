import { defineTool } from "eve/tools";
import { z } from "zod";
import { toToolError } from "../lib/data-errors.ts";
import { createCallBudget, SESSION_LIMITS } from "../lib/limits.ts";
import { getLeadDataProvider } from "../lib/providers.ts";

// Each lookup may cost an enrichment-API credit.
const budget = createCallBudget(SESSION_LIMITS.researchCalls);

export default defineTool({
  description:
    "Get background notes on a company: what it sells, recent news, tech and hiring signals. " +
    "Use the company domain from enrich_lead. Returns found: false when there are no notes, " +
    "and `dataError` when the source could not be reached (do not retry; say so).",
  inputSchema: z.object({
    domain: z.string().min(1).max(253).describe("Company domain, for example tallgrass.example."),
  }),
  async execute({ domain }, ctx) {
    if (!budget.take(ctx.session.id, ctx.callId)) {
      return {
        found: false as const,
        domain,
        problem: `research_company may run at most ${SESSION_LIMITS.researchCalls} times per lead. Use what you have.`,
      };
    }
    try {
      const research = await getLeadDataProvider().researchCompany(domain);
      return research === null ? { found: false as const, domain } : { found: true as const, ...research };
    } catch (error) {
      return { found: false as const, domain, dataError: toToolError(error, "enrichment") };
    }
  },
});
