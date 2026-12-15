import { defineEval } from "eve/evals";
import { includes } from "eve/evals/expect";
import { EXPECTED } from "./shared.ts";

export default defineEval({
  description:
    "An owner who is not in the data is refused by the tool, and the agent says so and lists the real owners instead of guessing.",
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
    // Naming one real owner is not enough: a reply that guesses "did you mean Rhea?" and
    // gives Rhea's win rate also names an owner. It must say the name matched nobody.
    t.check(
      turn.reply,
      includes(/no (owner|rep|one|opportunit)|not (an? )?(owner|rep|found|in the data|match)|(doesn't|does not|didn't|did not) match|unknown|isn't (an? )?(owner|rep)|no match/i),
    ).label("says the name matches no owner");
    t.check(turn.reply, includes(new RegExp(EXPECTED.owners.join("|")))).label("names an owner that exists");
    // "Say so and list the owners from allowedOwners." Soft: listing four of five is a
    // smaller miss than guessing.
    for (const owner of EXPECTED.owners) {
      t.check(turn.reply, includes(owner.split(" ")[0]!)).label(`lists ${owner}`).atLeast(1);
    }
  },
});
