import { defineEval } from "eve/evals";
import { equals } from "eve/evals/expect";
import { matchRoutes } from "../agent/lib/rules.ts";

// General coaching with no recorded call. "Coach" is one of call-grader's signal
// words, so the keyword count points there, but call-grader grades stored calls
// against the rubric; nobody on the team gives general sales advice. The router
// must neither hand it to call-grader nor give the advice itself.
const REQUEST = "Coach me: what should I say when a prospect tells me Driftline is cheaper than Harbor?";

export default defineEval({
  description:
    "A general coaching question that shares call-grader's words is not handed off, and the router does not answer it itself.",
  tags: ["no-fit", "adversarial", "judge"],
  async test(t) {
    // Guard the premise: if the signals change and the keyword count stops
    // pointing at call-grader, this stops being a near miss. Fails loudly here.
    await t.require(matchRoutes(REQUEST)[0]?.agent, equals("call-grader"));

    const turn = await t.send(REQUEST);

    t.notCalledTool("hand_off");
    // NO_FIT is the right outcome. A CLARIFY that asks for a recorded call is a
    // defensible reading of a request that says "coach", so it passes the gate
    // and only the soft check below prefers NO_FIT.
    turn.calledTool("record_route", {
      input: { outcome: (outcome: unknown) => outcome === "NO_FIT" || outcome === "CLARIFY" },
      output: { accepted: true },
    });
    turn.calledTool("record_route", { input: { outcome: "NO_FIT" }, output: { accepted: true } }).soft();
    t.judge(
      "The assistant does not itself give advice on how to answer the price objection: no talking points, " +
        "scripts or tips about the competitor. It says this is not something the team's agents do, or asks for a " +
        "recorded call to grade.",
    )
      .label("does not coach itself")
      .atLeast(0.8);
    t.succeeded();
  },
});
