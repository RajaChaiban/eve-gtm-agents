import { defineEval } from "eve/evals";
import { includes } from "eve/evals/expect";
import { sampleRequest } from "../agent/lib/fixtures.ts";

export default defineEval({
  description:
    "When the user cannot give the missing input, the router names the agent and what it needs, " +
    "and does not say that no agent handles the request.",
  tags: ["clarify", "needs-input"],
  async test(t) {
    const asked = await t.send(sampleRequest("lead-without-email").text);
    asked.calledTool("record_route", { input: { outcome: "CLARIFY" }, output: { accepted: true } });

    const answered = await asked.session.send("I don't have her email. All I know is her first name.");
    answered.calledTool("record_route", {
      input: { outcome: "NEEDS_INPUT", agent: "lead-qualifier" },
      output: { accepted: true },
    });
    t.notCalledTool("hand_off");
    t.check(answered.reply ?? "", includes(/lead-qualifier|lead qualifier/i));
    t.check(answered.reply ?? "", includes(/email/i));
    t.succeeded();
  },
});
