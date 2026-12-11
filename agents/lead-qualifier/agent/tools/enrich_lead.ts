import { defineTool } from "eve/tools";
import { leadFormSchema } from "../lib/schemas.ts";
import { getLeadDataProvider } from "../lib/providers.ts";
import { evaluateRules, leadId } from "../lib/rules.ts";

export default defineTool({
  description:
    "Look up the person and company behind a contact-sales form and run Harbor's fixed " +
    "qualification rules. Call this first, once per lead. The `rules` in the result are " +
    "computed in code: do not recalculate them. Keep the `leadId`; the other tools ask for it.",
  inputSchema: leadFormSchema,
  async execute(form) {
    const enrichment = await getLeadDataProvider().enrichLead(form.email);
    return { leadId: leadId(form), enrichment, rules: evaluateRules(form, enrichment) };
  },
});
