import { defineEval } from "eve/evals";
import { includes } from "eve/evals/expect";
import { AS_OF, countPattern, EXPECTED, groundingScore, hasOwnerCounts } from "./shared.ts";

export default defineEval({
  description: "A breakdown no metric tool covers goes through the typed query tool and is labelled an ad hoc query.",
  tags: ["query"],
  async test(t) {
    const question = "How many open enterprise deals does each rep own?";
    const turn = await t.send(question);
    const expected = EXPECTED.openEnterpriseByOwner;

    t.succeeded();
    // Status "open" or the four open stages are both correct inputs, so the
    // check is on what the tool returned: exactly these owners and counts.
    turn.calledTool("query_opportunities", {
      input: { groupBy: "owner" },
      output: (output: unknown) => hasOwnerCounts(output, expected.counts),
    });
    // Digits or words: "6" and "six" are the same answer.
    t.check(turn.reply, includes(new RegExp(`Dana[^\\n]*${countPattern(6)}`, "i"))).label("Dana owns 6");
    t.check(turn.reply, includes(new RegExp(`Theo[^\\n]*${countPattern(2)}`, "i"))).label("Theo owns 2");
    t.check(turn.reply, includes(AS_OF)).label("states the as-of date");
    // "For query_opportunities, say it is an ad hoc query and name the filters."
    // Soft: the wording varies, and the filters are already checked through the output.
    t.check(turn.reply, includes(/ad[- ]hoc/i)).label("says it is an ad hoc query").atLeast(1);
    t.score(groundingScore(turn.reply, turn.toolCalls, question)).label("numeric grounding").atLeast(1);
  },
});
