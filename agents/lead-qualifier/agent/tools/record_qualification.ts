import { defineTool } from "eve/tools";
import { z } from "zod";
import { leadFormSchema } from "../lib/schemas.ts";
import { checkLead } from "../lib/lead-check.ts";
import { TEXT_LIMITS } from "../lib/limits.ts";
import { getLeadDataProvider } from "../lib/providers.ts";
import { CRM_LOG_STEP, leadId, NEXT_STEP, validateDecision } from "../lib/rules.ts";
import { CATEGORIES } from "../lib/types.ts";

export default defineTool({
  description:
    "State the qualification decision for a lead and have it checked. Give the reasons first, " +
    "then the category. The tool re-runs the fixed rules and refuses a category they do not " +
    "allow, or a form that differs from the one enrich_lead saw. If it returns accepted: false, " +
    "fix what `problem` names and call it again. It checks the decision; it does not store it.",
  // Key order is deliberate: the model writes `reasons` before `category`,
  // so the decision follows from the reasons instead of being justified afterwards.
  inputSchema: z.object({
    leadId: z.string().min(1).describe("The leadId that enrich_lead returned."),
    lead: leadFormSchema.describe("The same form fields you gave enrich_lead, unchanged."),
    reasons: z
      .array(z.string().min(1).max(TEXT_LIMITS.reason))
      .min(1)
      .max(5)
      .describe("One short sentence each. Cite a rule result, a research note, or the lead's own words."),
    category: z.enum(CATEGORIES).describe("Decide this last, from the reasons above."),
  }),
  async execute({ leadId: id, lead, reasons, category }) {
    const provider = getLeadDataProvider();
    // Fails closed: when the lead data cannot be loaded, only FOLLOW_UP is allowed.
    const { rules } = await checkLead(provider, lead);
    // The rules must run on the form enrich_lead saw, not on a retyped one
    // (a blank message filled in later would otherwise unblock QUALIFIED).
    if (leadId(lead) !== id) {
      return {
        accepted: false as const,
        problem:
          "The leadId does not match these lead fields. Pass the form exactly as you gave it to " +
          "enrich_lead, with the leadId it returned.",
        allowedCategories: rules.allowedCategories,
      };
    }
    const check = validateDecision(category, rules);
    if (!check.ok) {
      return {
        accepted: false as const,
        problem: check.problem,
        allowedCategories: rules.allowedCategories,
      };
    }
    // With a real CRM connected the decision is also logged there, through log_to_crm and a person.
    const nextStep = provider.crm !== null ? `${NEXT_STEP[category]} ${CRM_LOG_STEP}` : NEXT_STEP[category];
    return { accepted: true as const, leadId: id, category, reasons, nextStep };
  },
});
