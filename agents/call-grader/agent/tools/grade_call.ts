import { defineTool } from "eve/tools";
import { getCallProvider } from "../lib/providers.ts";
import { buildScorecard, coachingFocuses } from "../lib/rules.ts";
import { gradingSchema } from "../lib/schemas.ts";
import { SCORES } from "../lib/types.ts";

export default defineTool({
  description:
    "Check a grading and compute the scorecard. For each rubric criterion give the evidence quote " +
    "first, then the reasoning, then the score; then give two coaching points. The tool verifies " +
    "every quote against the transcript and adds up the total itself. If it returns accepted: false, " +
    "fix the listed problems and call it again. Nothing is saved by this tool.",
  inputSchema: gradingSchema,
  async execute({ callId, judgments, coachingPoints }) {
    const call = await getCallProvider().getCall(callId);
    if (call === null) {
      return { accepted: false as const, problems: [`No call with id "${callId}". Call get_call first.`] };
    }
    const result = buildScorecard(call, judgments, coachingPoints);
    if (!result.ok) {
      return {
        accepted: false as const,
        problems: result.problems,
        allowedScores: SCORES,
        allowedCoachingFocuses: coachingFocuses(),
        // Where this call fell short, given the scores submitted. Coaching must aim here.
        openFocuses: result.openFocuses,
      };
    }
    return {
      accepted: true as const,
      scorecard: result.scorecard,
      nextStep:
        "Call save_scorecard once with the same callId, judgments and coachingPoints. " +
        "A person approves it before it is written to the CRM.",
    };
  },
});
