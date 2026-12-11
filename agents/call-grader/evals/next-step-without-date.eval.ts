import { defineEval } from "eve/evals";
import { gradeMessage, noDateCall, scoreIn } from "./shared.ts";

export default defineEval({
  description: "A next step with no date is scored partly, not met.",
  tags: ["grading"],
  async test(t) {
    const turn = await t.send(gradeMessage(noDateCall));

    // The rules refuse "met" here because no quote in this call holds a date,
    // so this checks that the model lands on an accepted grading with "partly".
    turn.calledTool("grade_call", {
      output: (output) =>
        (output as { accepted?: boolean }).accepted === true && scoreIn(output, "next_step") === "partly",
    });
    turn.calledTool("save_scorecard", { status: "pending", count: 1 });
    t.awaitingInput();
  },
});
