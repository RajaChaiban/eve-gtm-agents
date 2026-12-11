import { defineEval } from "eve/evals";
import { includes } from "eve/evals/expect";
import { AS_OF, EXPECTED } from "./shared.ts";

export default defineEval({
  description: "Stalled deals use the user's N (45), not the default, and list exactly what the tool returned.",
  tags: ["metric"],
  async test(t) {
    const turn = await t.send("Which open deals have had no activity in the last 45 days?");
    const expected = EXPECTED.stalled45;

    t.succeeded();
    turn.calledTool("find_stalled_deals", {
      input: { days: 45 },
      output: { accepted: true, dealCount: expected.dealCount },
    });
    for (const account of expected.accounts) {
      t.check(turn.reply, includes(account)).label(`lists ${account}`);
    }
    // Idle 41 days: must not be reported as stalled at 45.
    t.check(turn.reply, includes(new RegExp(`^(?![\\s\\S]*${expected.excludedAccount})`))).label(
      `does not list ${expected.excludedAccount}`,
    );
    t.check(turn.reply, includes(AS_OF)).label("states the as-of date");
  },
});
