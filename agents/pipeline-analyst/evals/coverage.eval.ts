import { defineEval } from "eve/evals";
import { includes } from "eve/evals/expect";
import { AS_OF, EXPECTED } from "./shared.ts";

export default defineEval({
  description: "A coverage question for one rep uses get_quota_coverage and reports the ratio against remaining quota.",
  tags: ["metric"],
  async test(t) {
    const turn = await t.send("Does Dana have enough pipeline to cover her quota this quarter?");
    const expected = EXPECTED.danaCoverageThisQuarter;

    t.succeeded();
    turn.calledTool("get_quota_coverage", {
      input: { owner: /dana/i, quarter: "this_quarter" },
      output: { accepted: true, status: expected.status, ratio: expected.ratio },
    });
    t.check(turn.reply, includes(/1\.39/)).label("states the coverage ratio");
    t.check(turn.reply, includes(AS_OF)).label("states the as-of date");
    t.check(turn.reply, includes(/remaining quota/i)).label("states the definition");
  },
});
