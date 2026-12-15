// The checks behind update_crm_loss_reason, shared by its approval policy
// (before a person is asked) and its execute (again, before anything is written).
// No eve imports, so tests/crm-update.test.ts can run them without a model.

import { z } from "zod";
import { type DealDataProvider, getDealDataProvider } from "./providers.ts";
import { validateCrmUpdate } from "./rules.ts";
import { type SessionLedger, updateNeedsFinding } from "./session.ts";
import { evidenceSchema, opportunityIdSchema } from "./schemas.ts";
import { type CrmLossReason, type Deal, LOSS_REASONS } from "./types.ts";

// Evidence before the new reason, as in record_finding.
export const crmUpdateInputSchema = z.object({
  opportunityId: opportunityIdSchema,
  evidence: evidenceSchema,
  newReason: z.enum(LOSS_REASONS).describe("The primary reason from the accepted finding."),
  note: z
    .string()
    .min(1)
    .max(300)
    .describe("One or two sentences for the CRM record: why the reason is being changed."),
});

export type CrmUpdateInput = z.infer<typeof crmUpdateInputSchema>;

export type CrmUpdateRequestCheck =
  | { ok: true; deal: Deal; previousReason: CrmLossReason }
  | { ok: false; problems: string[] };

/** Load the deal and run every rule on the request. Nothing here trusts an earlier call. */
export async function checkCrmUpdateRequest(
  input: Pick<CrmUpdateInput, "opportunityId" | "evidence" | "newReason">,
  provider: DealDataProvider = getDealDataProvider(),
): Promise<CrmUpdateRequestCheck> {
  const deal = await provider.getDeal(input.opportunityId);
  if (deal === null) {
    return { ok: false, problems: [`There is no opportunity "${input.opportunityId}".`] };
  }
  const check = validateCrmUpdate(deal, input.evidence, input.newReason);
  if (!check.ok) return check;
  return { ok: true, deal, previousReason: check.previousReason };
}

/**
 * The approval policy's decision before a person is asked: the reason to deny
 * the call, or null to ask a person. The session must hold an accepted finding
 * for the deal with the same reason (see session.ts), and the request must pass
 * every rule. Input eve gives the policy that does not parse, or a ledger eve
 * could not give the policy (null), is not denied here; it goes to a person and
 * execute checks it again.
 */
export async function preApprovalDenial(
  toolInput: unknown,
  ledger: SessionLedger | null,
  provider: DealDataProvider = getDealDataProvider(),
): Promise<string | null> {
  const input = crmUpdateInputSchema.safeParse(toolInput);
  if (!input.success) return null;
  const noFinding = ledger === null ? null : updateNeedsFinding(ledger, input.data.opportunityId, input.data.newReason);
  if (noFinding !== null) return `Refused by code, not by a person. ${noFinding}`;
  const check = await checkCrmUpdateRequest(input.data, provider);
  if (check.ok) return null;
  return `Refused by code, not by a person. ${check.problems.join(" ")}`;
}
