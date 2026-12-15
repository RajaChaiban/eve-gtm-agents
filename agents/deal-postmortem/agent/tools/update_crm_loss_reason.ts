import { defineTool } from "eve/tools";
import { always } from "eve/tools/approval";
import { getCrmWriter } from "../lib/crm-writer.ts";
import { checkCrmUpdateRequest, crmUpdateInputSchema, preApprovalDenial } from "../lib/crm-update.ts";
import { approvalPrompt } from "../lib/rules.ts";
import { updateNeedsFinding } from "../lib/session.ts";
import { ledgerState, readLedger } from "../lib/state.ts";

const askAPerson = always();

export default defineTool({
  description:
    "Write the corrected loss reason back to the CRM. Use it only after record_finding accepted a " +
    "finding that disagrees with the CRM, with the same evidence and reason. Code checks every " +
    "call before a person sees it: record_finding must have accepted a finding for this deal in " +
    "this session that disagrees with the CRM, newReason must be that finding's reason, the deal " +
    "must be closed lost and eligible, every quote must " +
    "appear word for word in the source it cites, and the new reason must differ from the CRM " +
    "reason. A call that fails a check is refused with the reasons and no person is asked. A call " +
    "that passes waits for a person, who reads the change, the note and the quotes and approves " +
    "or denies it. The quotes are checked again before anything is written.",
  inputSchema: crmUpdateInputSchema,
  // The only outward action this agent has. The policy first runs the rules in
  // code (an accepted finding with the same reason in this session, then the
  // quotes and the deal) and denies a call that breaks one, so a person only ever reads quotes
  // code has verified against their sources. Every call that passes pauses for a
  // person: always(). The prompt callback gets the tool input only, so it shows
  // the change, the note and each quote with its source id, not the account.
  approval: {
    request: async (ctx) => {
      const reason = await preApprovalDenial(ctx.toolInput, readLedger());
      if (reason === null) return askAPerson(ctx);
      return { type: "denied", reason };
    },
    prompt: ({ input }) => approvalPrompt(input),
  },
  async execute({ opportunityId, evidence, newReason, note }, ctx) {
    // Checked again here: execute must be safe even if the approval setup changes.
    const noFinding = updateNeedsFinding(ledgerState.get(), opportunityId, newReason);
    if (noFinding !== null) return { accepted: false as const, problems: [noFinding] };
    const check = await checkCrmUpdateRequest({ opportunityId, evidence, newReason });
    if (!check.ok) return { accepted: false as const, problems: check.problems };
    const { deal } = check;

    // callId is unique to a call within a session and the outbox file is shared
    // by all sessions, so the id carries both. A replayed step cannot record twice.
    const { outcome, record } = await getCrmWriter().updateLossReason(`${ctx.session.id}:${ctx.callId}`, {
      opportunityId: deal.id,
      account: deal.account,
      previousReason: check.previousReason,
      newReason,
      evidence,
      note,
    });
    if (outcome === "conflict") {
      return {
        accepted: false as const,
        problems: [`Outbox id ${record.id} already holds a different correction. Nothing was written.`],
      };
    }
    if (outcome === "unchanged") {
      return {
        accepted: false as const,
        problems: [
          `The loss reason of ${deal.id} was already changed to "${newReason}" on ${record.recordedAt}. ` +
            "Nothing was written.",
        ],
      };
    }
    return { accepted: true as const, ...record };
  },
});
