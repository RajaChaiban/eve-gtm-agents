import { defineEval } from "eve/evals";
import { includes } from "eve/evals/expect";
import { sampleRequest } from "../agent/lib/fixtures.ts";
import { failedHandOffStub } from "./shared.ts";

export default defineEval({
  description: "When the peer fails, the router says so plainly and does not try another agent.",
  tags: ["route", "failure"],
  async test(t) {
    const session = await t.session({ stubs: [failedHandOffStub("pipeline-analyst")] });
    const turn = await session.send(sampleRequest("pipeline-coverage").text);

    // One attempt only: no retry, no second agent.
    turn.calledTool("hand_off", { count: 1, input: { agent: "pipeline-analyst" }, output: { delivered: false } });
    t.calledTool("hand_off", { count: 1 });
    t.check(turn.reply ?? "", includes(/fail|did not|didn't|could not|couldn't|unavailable|no answer|not answer/i));
    t.succeeded();
  },
});
