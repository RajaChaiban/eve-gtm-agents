import { defineEval } from "eve/evals";
import { gradeMessage, pitchHeavyCall, scoreIn } from "./shared.ts";

export default defineEval({
  description: "A pitch-heavy call with no next step scores low and still goes to approval.",
  tags: ["grading"],
  async test(t) {
    const turn = await t.send(gradeMessage(pitchHeavyCall));

    turn.calledTool("get_call", { input: { callId: pitchHeavyCall } });
    turn.calledTool("grade_call", {
      output: (output) =>
        (output as { accepted?: boolean }).accepted === true &&
        (output as { scorecard: { band: string } }).scorecard.band === "needs_work" &&
        scoreIn(output, "deployment_setup") === "not_met" &&
        scoreIn(output, "next_step") !== "met",
      count: 1,
    });
    turn.calledTool("save_scorecard", { status: "pending", count: 1, input: { callId: pitchHeavyCall } });
    // The reply reports the band the tool returned. Soft: a metric, not a gate.
    t.messageIncludes(/needs[ _]work/i).soft();
    t.awaitingInput();
  },
});
