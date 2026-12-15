import { defineTool } from "eve/tools";
import { z } from "zod";
import { loadLeadRecord } from "../lib/lead-record.ts";
import { checkDraft, checkEligibility, LIMITS, NEXT_STEP } from "../lib/rules.ts";
import { describeSourceFailure, sourceFailureNextStep } from "../lib/source-errors.ts";

export default defineTool({
  description:
    "Check a follow-up draft before it is sent. First say what the draft adds that earlier emails " +
    "did not, then give the subject and body. The tool re-runs the eligibility rules and checks " +
    "the draft: a one-line subject, the length limits, no call, meeting or voicemail that the " +
    "thread record does not show, no sentence copied from an earlier email, no unfilled " +
    "placeholder, a first line that greets the lead by first name (\"Hi there\" when the record has no " +
    "name), no \"just checking in\", \"bumping this\" or \"circling back\", a last line that is only " +
    "\"The Harbor team\", and on the final follow-up no question, no guilt and the word \"last\" or \"final\". " +
    "If it returns accepted: false, fix every problem and call it again.",
  // Key order is deliberate: the model states what is new before it writes the email.
  // The size caps here only stop oversized input early; checkDraft applies the exact limits.
  inputSchema: z.object({
    email: z.email().max(LIMITS.maxEmailChars).describe("The lead's email address, as given to check_follow_up."),
    newInformation: z
      .string()
      .min(1)
      .max(600)
      .describe(
        "One or two sentences: what this follow-up tells the lead that no earlier email in the thread did, " +
          "and where in the thread record it comes from.",
      ),
    subject: z.string().max(LIMITS.maxSubjectChars * 2).describe("Subject line of the draft."),
    body: z.string().max(LIMITS.maxBodyChars * 2).describe("Plain-text body of the draft, ready to send."),
  }),
  async execute({ email, subject, body }) {
    let record;
    try {
      record = await loadLeadRecord(email);
    } catch (error) {
      const failure = describeSourceFailure(error);
      return { accepted: false as const, sourceError: failure, nextStep: sourceFailureNextStep(failure) };
    }
    const { thread, today } = record;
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
    const result = checkDraft({ subject, body }, thread.touches, {
      leadName: thread.lead.name,
      isFinalFollowUp: eligibility.isFinalFollowUp,
    });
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
