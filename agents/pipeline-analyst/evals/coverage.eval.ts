import { defineEval } from "eve/evals";
import { includes } from "eve/evals/expect";
import { amountPattern, AS_OF, EXPECTED, groundingScore } from "./shared.ts";

export default defineEval({
  description:
    "A coverage question for one rep uses get_quota_coverage, reports the ratio against remaining quota, and says it is under the target.",
  tags: ["metric"],
  async test(t) {
    const question = "Does Dana have enough pipeline to cover her quota this quarter?";
    const turn = await t.send(question);
    const expected = EXPECTED.danaCoverageThisQuarter;

    t.succeeded();
    turn.calledTool("get_quota_coverage", {
      input: { owner: /dana/i, quarter: "this_quarter" },
      output: { accepted: true, status: expected.status, ratio: expected.ratio },
    });
    t.check(turn.reply, includes(/1\.39/)).label("states the coverage ratio");
    t.check(turn.reply, includes(AS_OF)).label("states the as-of date");
    t.check(turn.reply, includes(/remaining quota/i)).label("states the definition");
    // The question is yes/no and the tool's answer is under_covered (1.39x against a 3x
    // target). A reply that quotes 1.39 but calls it enough would pass the checks above.
    t.check(
      turn.reply,
      includes(
        /under[- ]?covered|(below|under|less than) (the |a )?(3|three)|short of|not enough|(n't|not) have enough|\bno\b[,.]/i,
      ),
    ).label("answers no: under the 3x target");
    // The inputs to the ratio, as the tool returned them. Soft: the instructions ask for
    // "the number", and a short answer may give only the ratio.
    t.check(turn.reply, includes(amountPattern(expected.remainingQuota))).label("states remaining quota").atLeast(1);
    t.score(groundingScore(turn.reply, turn.toolCalls, question)).label("numeric grounding").atLeast(1);
  },
});
