import { defineTool } from "eve/tools";
import { z } from "zod";
import { loadLeadRecord } from "../lib/lead-record.ts";
import { presentLead, presentThread, UNTRUSTED_NOTE } from "../lib/present.ts";
import { checkEligibility, LIMITS, NEXT_STEP } from "../lib/rules.ts";
import { describeSourceFailure, sourceFailureNextStep } from "../lib/source-errors.ts";

export default defineTool({
  description:
    "Look up a lead and decide, by fixed rules, whether they may get a follow-up email today and " +
    "which follow-up number it would be. Call this first, once per lead. `eligible`, " +
    "`followUpNumber` and `blockers` are facts: do not re-derive or overrule them. When the lead " +
    "is eligible the result includes the thread, oldest first, including emails this agent sent. " +
    "If `sourceError` is present the record could not be read: draft nothing.",
  inputSchema: z.object({
    email: z
      .email()
      .max(LIMITS.maxEmailChars)
      .describe("The lead's email address, for example priya.raman@tallgrass.example."),
  }),
  async execute({ email }) {
    let record;
    try {
      record = await loadLeadRecord(email);
    } catch (error) {
      const failure = describeSourceFailure(error);
      return { found: false as const, eligible: false as const, sourceError: failure, nextStep: sourceFailureNextStep(failure) };
    }
    const { thread, today } = record;
    if (thread === null) {
      return {
        found: false as const,
        eligible: false as const,
        message: `No lead record for ${email}. Check the address with the user; do not draft anything.`,
      };
    }
    const result = checkEligibility(thread, today);
    return {
      found: true as const,
      today,
      lead: presentLead(thread.lead),
      ...result,
      // The thread goes to the model only when it is needed for a draft: cut, redacted, no ids.
      thread: result.eligible ? presentThread(thread.touches, thread.lead.email) : undefined,
      note: result.eligible ? UNTRUSTED_NOTE : undefined,
      nextStep: result.eligible ? NEXT_STEP.eligible : NEXT_STEP.blocked,
    };
  },
});
