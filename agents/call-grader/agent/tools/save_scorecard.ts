import { defineTool } from "eve/tools";
import { always } from "eve/tools/approval";
import { crmRecordId, getCrm } from "../lib/crm.ts";
import { getCallProvider } from "../lib/providers.ts";
import { approvalPrompt, buildScorecard, type ScorecardResult } from "../lib/rules.ts";
import { type Grading, gradingSchema } from "../lib/schemas.ts";
import type { Scorecard } from "../lib/types.ts";

const askAPerson = always();

// eve builds the approval prompt synchronously, right after the async policy
// for the same tool call. The policy keeps the scorecard it verified here, by
// tool call id, so the prompt can name the rep, account and measures without
// loading the call again. If the entry is missing (another process built the
// prompt), approvalPrompt says the details could not be loaded.
const verifiedForPrompt = new Map<string, Scorecard>();
const MAX_KEPT = 50;

function keepForPrompt(callId: string, scorecard: Scorecard): void {
  verifiedForPrompt.delete(callId);
  verifiedForPrompt.set(callId, scorecard);
  while (verifiedForPrompt.size > MAX_KEPT) {
    const oldest = verifiedForPrompt.keys().next().value;
    if (oldest === undefined) break;
    verifiedForPrompt.delete(oldest);
  }
}

/** Load the call and run every check again. Nothing here trusts an earlier grade_call. */
async function check(grading: Grading): Promise<ScorecardResult> {
  const call = await getCallProvider().getCall(grading.callId);
  if (call === null) return { ok: false, problems: [`No call with id "${grading.callId}".`], openFocuses: [] };
  return buildScorecard(call, grading.judgments, grading.coachingPoints);
}

export default defineTool({
  description:
    "Save a call's scorecard to the CRM. Pass exactly the callId, judgments and coachingPoints " +
    "that grade_call accepted. Code runs the same checks first: a grading that fails one is " +
    "refused with the reasons and no person is asked. A grading that passes waits for a person, " +
    "who sees the call, rep and account, the total, every score with its quote, the measures and " +
    "their flags, and both coaching points, and approves or denies it.",
  inputSchema: gradingSchema,
  // The only outward action this agent has. The policy first runs the rules in
  // code and denies a grading that breaks one, so a person is never asked to
  // approve it. Every grading that passes pauses for a person: always().
  approval: {
    request: async (ctx) => {
      // eve may call a policy without usable input. Then keep the gate; execute checks again.
      const input = gradingSchema.safeParse(ctx.toolInput);
      if (!input.success) return askAPerson(ctx);
      const result = await check(input.data);
      if (result.ok) {
        keepForPrompt(ctx.callId, result.scorecard);
        return askAPerson(ctx);
      }
      verifiedForPrompt.delete(ctx.callId);
      return {
        type: "denied",
        reason: `Refused by the rules in code, not by a person. ${result.problems.join(" ")}`,
      };
    },
    prompt: ({ input, callId }) => approvalPrompt(input, verifiedForPrompt.get(callId)),
  },
  async execute(input, ctx) {
    // Checked again here: execute must be safe even if the approval setup changes.
    const result = await check(input);
    if (!result.ok) return { saved: false as const, problems: result.problems };

    const { outcome, record } = await getCrm().saveScorecard(crmRecordId(ctx.session.id, ctx.callId), result.scorecard);
    if (outcome === "conflict") {
      return {
        saved: false as const,
        problems: [`CRM record ${record.id} already holds a different scorecard. Nothing was saved.`],
      };
    }
    return {
      saved: true as const,
      id: record.id,
      status: record.status,
      savedAt: record.savedAt,
      callId: record.scorecard.callId,
      total: record.scorecard.total,
      max: record.scorecard.max,
      percent: record.scorecard.percent,
      band: record.scorecard.band,
    };
  },
});
