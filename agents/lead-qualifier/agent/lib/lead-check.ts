// Load a lead's data and run the rules, failing closed. Every tool that needs
// the rules goes through here, so a CRM outage is handled the same way everywhere.

import { toToolError, type ToolDataError } from "./data-errors.ts";
import type { LeadDataProvider } from "./providers.ts";
import { dataUnavailableReport, evaluateRules, type RuleReport } from "./rules.ts";
import type { Enrichment, LeadForm } from "./types.ts";

export type LeadCheck =
  | { ok: true; enrichment: Enrichment; rules: RuleReport }
  | { ok: false; error: ToolDataError; rules: RuleReport };

export async function checkLead(provider: LeadDataProvider, form: LeadForm): Promise<LeadCheck> {
  try {
    const enrichment = await provider.enrichLead(form.email);
    return { ok: true, enrichment, rules: evaluateRules(form, enrichment) };
  } catch (error) {
    const dataError = toToolError(error, "crm");
    return { ok: false, error: dataError, rules: dataUnavailableReport(form, dataError.message) };
  }
}
