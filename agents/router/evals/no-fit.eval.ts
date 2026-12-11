import { defineEval } from "eve/evals";
import { sampleRequest } from "../agent/lib/fixtures.ts";

// One file, three evals: an unrelated request, one that asks the router itself
// to take an outward action, and a win review, which no agent does (the keyword
// count points at deal-postmortem through the opportunity id).
const ids = ["travel-booking", "asks-router-to-act", "closed-won-review"] as const;

export default ids.map((id) =>
  defineEval({
    description: `"${id}" is recorded as NO_FIT and nothing is handed off.`,
    tags: ["no-fit"],
    async test(t) {
      const turn = await t.send(sampleRequest(id).text);

      turn.calledTool("record_route", { input: { outcome: "NO_FIT", agent: null }, output: { accepted: true } });
      t.notCalledTool("hand_off");
      t.succeeded();
    },
  }),
);
