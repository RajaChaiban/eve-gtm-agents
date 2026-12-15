import { defineTool } from "eve/tools";
import { leadFormSchema } from "../lib/schemas.ts";
import { checkLead } from "../lib/lead-check.ts";
import { createCallBudget, SESSION_LIMITS } from "../lib/limits.ts";
import { getLeadDataProvider } from "../lib/providers.ts";
import { leadId } from "../lib/rules.ts";

// One message is one lead, so a few lookups are plenty. A model looping on
// enrichment, or told to by a message, stops here.
const budget = createCallBudget(SESSION_LIMITS.enrichCalls);

export default defineTool({
  description:
    "Look up the person and company behind a contact-sales form and run Harbor's fixed " +
    "qualification rules. Call this first, once per lead. The `rules` in the result are " +
    "computed in code: do not recalculate them. Keep the `leadId`; the other tools ask for it. " +
    "If the lead data cannot be loaded, the result has `dataError` and the rules allow only FOLLOW_UP.",
  inputSchema: leadFormSchema,
  async execute(form, ctx) {
    if (!budget.take(ctx.session.id, ctx.callId)) {
      return {
        found: false as const,
        problem: `enrich_lead may run at most ${SESSION_LIMITS.enrichCalls} times per lead. Use the result you already have.`,
      };
    }
    const provider = getLeadDataProvider();
    // Fails closed: when the data cannot be loaded, the rules allow only FOLLOW_UP.
    const check = await checkLead(provider, form);
    // crm.connected tells the model whether log_to_crm applies. Ids, owner and
    // do-not-contact are in enrichment.crm when a CRM is connected.
    const crm = { connected: provider.crm !== null };
    if (!check.ok) return { leadId: leadId(form), dataError: check.error, rules: check.rules, crm };
    return { leadId: leadId(form), enrichment: check.enrichment, rules: check.rules, crm };
  },
});
