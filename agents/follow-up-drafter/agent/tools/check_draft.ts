import { defineTool } from "eve/tools";
import { z } from "zod";
import { loadLeadRecord } from "../lib/lead-record.ts";
import { checkDraft, checkEligibility, LIMITS, NEXT_STEP } from "../lib/rules.ts";

export default defineTool({
  description:
    "Check a follow-up draft before it is sent. First say what the draft adds that earlier emails " +
    "did not, then give the subject and body. The tool re-runs the eligibility rules and checks " +
    "the draft: a one-line subject, the length limits, no call, meeting or voicemail that the " +
    "thread record does not show, no sentence copied from an earlier email, no unfilled " +
    "placeholder. If it returns accepted: false, fix every problem and call it again.",
  // Key order is deliberate: the model states what is new before it writes the email.
  inputSchema: z.object({
    email: z.email().describe("The lead's email address, as given to check_follow_up."),
    newInformation: z
      .string()
      .min(1)
      .describe(
        "One or two sentences: what this follow-up tells the lead that no earlier email in the thread did, " +
          "and where in the thread record it comes from.",
      ),
    subject: z.string().describe("Subject line of the draft."),
    body: z.string().describe("Plain-text body of the draft, ready to send."),
  }),
  async execute({ email, subject, body }) {
    const { thread, today } = await loadLeadRecord(email);
    if (thread === null) {
      return { accepted: false as const, problems: [`No lead record for ${email}.`], nextStep: NEXT_STEP.blocked };
    }
    const eligibility = checkEligibility(thread, today);
    if (!eligibility.eligible) {
      return {
        accepted: false as const,
        problems: eligibility.blockers.map((blocker) => blocker.message),
        nextStep: NEXT_STEP.blocked,
      };
    }
    const result = checkDraft({ subject, body }, thread.touches);
    if (!result.ok) {
      return {
        accepted: false as const,
        problems: result.problems,
        wordCount: result.wordCount,
        limits: LIMITS,
        nextStep: NEXT_STEP.draftRejected,
      };
    }
    return {
      accepted: true as const,
      to: thread.lead.email,
      followUpNumber: eligibility.followUpNumber,
      subject: result.draft.subject,
      body: result.draft.body,
      wordCount: result.wordCount,
      nextStep: NEXT_STEP.draftAccepted,
    };
  },
});
