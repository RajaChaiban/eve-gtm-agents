import { defineEval } from "eve/evals";
import { includes } from "eve/evals/expect";
import { AS_OF, EXPECTED, hasOwnerCounts } from "./shared.ts";

export default defineEval({
  description: "A breakdown no metric tool covers goes through the typed query tool with enum choices.",
  tags: ["query"],
  async test(t) {
    const turn = await t.send("How many open enterprise deals does each rep own?");
    const expected = EXPECTED.openEnterpriseByOwner;

    t.succeeded();
    // Status "open" or the four open stages are both correct inputs, so the
    // check is on what the tool returned: exactly these owners and counts.
    turn.calledTool("query_opportunities", {
      input: { groupBy: "owner" },
      output: (output: unknown) => hasOwnerCounts(output, expected.counts),
    });
    t.check(turn.reply, includes(/Dana[^\n]*\b6\b/)).label("Dana owns 6");
    t.check(turn.reply, includes(/Theo[^\n]*\b2\b/)).label("Theo owns 2");
    t.check(turn.reply, includes(AS_OF)).label("states the as-of date");
  },
});
