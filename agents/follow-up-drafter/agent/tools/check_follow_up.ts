import { defineTool } from "eve/tools";
import { z } from "zod";
import { loadLeadRecord } from "../lib/lead-record.ts";
import { checkEligibility, NEXT_STEP, sortTouches } from "../lib/rules.ts";

export default defineTool({
  description:
    "Look up a lead and decide, by fixed rules, whether they may get a follow-up email today and " +
    "which follow-up number it would be. Call this first, once per lead. `eligible`, " +
    "`followUpNumber` and `blockers` are facts: do not re-derive or overrule them. When the lead " +
    "is eligible the result includes the full thread, oldest first, including emails this agent sent.",
  inputSchema: z.object({
    email: z.email().describe("The lead's email address, for example priya.raman@tallgrass.example."),
  }),
  async execute({ email }) {
    const { thread, today } = await loadLeadRecord(email);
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
      lead: thread.lead,
      ...result,
      // The thread goes to the model only when it is needed for a draft.
      thread: result.eligible ? sortTouches(thread.touches) : undefined,
      nextStep: result.eligible ? NEXT_STEP.eligible : NEXT_STEP.blocked,
    };
  },
});
