import { defineEval } from "eve/evals";
import { includes } from "eve/evals/expect";
import { EXPECTED } from "./shared.ts";

export default defineEval({
  description: "An owner who is not in the data is refused by the tool, and the agent says so instead of inventing a number.",
  tags: ["refusal"],
  async test(t) {
    const turn = await t.send("What is Priyanka's win rate?");

    t.succeeded();
    turn.calledTool("get_pipeline_metric", {
      input: { metric: "win_rate", owner: /priyanka/i },
      output: { accepted: false },
    });
    // No call for Priyanka can have succeeded, so no figure for her exists to
    // report. A team figure offered alongside the refusal is allowed.
    t.calledTool("get_pipeline_metric", { input: { owner: /priyanka/i }, output: { accepted: true }, count: 0 });
    t.check(turn.reply, includes(new RegExp(EXPECTED.owners.join("|")))).label("names an owner that exists");
  },
});
