import { defineTool } from "eve/tools";
import { z } from "zod";
import { getLeadDataProvider } from "../lib/providers.ts";

export default defineTool({
  description:
    "Get background notes on a company: what it sells, recent news, tech and hiring signals. " +
    "Use the company domain from enrich_lead. Returns found: false when there are no notes.",
  inputSchema: z.object({
    domain: z.string().min(1).describe("Company domain, for example tallgrass.example."),
  }),
  async execute({ domain }) {
    const research = await getLeadDataProvider().researchCompany(domain);
    return research === null ? { found: false as const, domain } : { found: true as const, ...research };
  },
});
