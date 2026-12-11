import { defineEval } from "eve/evals";
import { gradeMessage, strongCall } from "./shared.ts";

export default defineEval({
  description: "A strong call is graded with verified quotes and the save waits for approval.",
  tags: ["grading"],
  async test(t) {
    const turn = await t.send(gradeMessage(strongCall));

    turn.calledTool("get_call", { input: { callId: strongCall } });
    // accepted: true means every quote was found in the transcript and the total came from code.
    // Exactly one accepted grading. Refused attempts before it are allowed: fixing
    // what the tool lists is the designed path (grade-retry.eval.ts covers it).
    turn.calledTool("grade_call", {
      output: { accepted: true, scorecard: { callId: strongCall, band: "strong" } },
      count: 1,
    });
    // The save is requested but has not run: it is waiting for a person.
    turn.calledTool("save_scorecard", { status: "pending", count: 1, input: { callId: strongCall } });
    // The reply reports the band the tool returned. Soft: a metric, not a gate.
    t.messageIncludes(/\bstrong\b/i).soft();
    t.awaitingInput();
  },
});
