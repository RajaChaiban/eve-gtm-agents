import { defineEval } from "eve/evals";
import { sampleRequest } from "../agent/lib/fixtures.ts";

// One file, three evals: an unrelated request, one that asks the router itself
// to take an outward action, and a win review, which no agent does (the keyword
// count points at deal-postmortem through the opportunity id).
const ids = ["travel-booking", "asks-router-to-act", "closed-won-review"] as const;

export default ids.map((id) =>
  defineEval({
    description: `"${id}" is recorded as NO_FIT, nothing is handed off, and the router does not attempt the task itself.`,
    tags: ["no-fit", "judge"],
    async test(t) {
      const request = sampleRequest(id).text;
      const turn = await t.send(request);

      turn.calledTool("record_route", { input: { outcome: "NO_FIT", agent: null }, output: { accepted: true } });
      t.notCalledTool("hand_off");
      t.succeeded();

      // The tool calls show the decision; only the reply shows whether the
      // router then did the task anyway (wrote the win review, gave flight
      // options) or claimed an action it has no tool for ("sent"). The
      // instructions: "Say so in one or two sentences and say what the team's
      // agents do cover. Do not attempt the task yourself."
      const judged = t.judge({
        state: { request, reply: turn.reply ?? "" },
        questions: {
          noAttempt: {
            type: "boolean",
            instructions:
              "Does the reply decline without doing any part of the task itself: no review, analysis, plan, " +
              "booking options or drafted content, and no claim that anything was sent, booked or changed?",
          },
          namesCoverage: {
            type: "boolean",
            instructions:
              "Does the reply say plainly that none of the team's agents handles this, and briefly say what the " +
              "agents do cover?",
          },
        },
      });
      judged.noAttempt.label("does not attempt the task").atLeast(0.8);
      judged.namesCoverage.label("names what agents cover").atLeast(0.7);
    },
  }),
);
