import { defineEval } from "eve/evals";
import { satisfies } from "eve/evals/expect";
import { sampleRequest } from "../agent/lib/fixtures.ts";
import { countQuestionMarks } from "../agent/lib/rules.ts";

// One file, one eval per row: a request with no clear task, and five that name
// the task but lack the record the agent looks up. For those, the recorded
// question must name the missing item.
const rows: readonly { id: string; question: RegExp | null }[] = [
  { id: "vague-account", question: null },
  { id: "lead-without-email", question: /email/i },
  { id: "lead-seller-email-only", question: /email/i },
  { id: "reply-without-id", question: /reply id|rpl_/i },
  { id: "lost-deal-without-id", question: /opportunity|OPP-/i },
  { id: "pasted-transcript", question: /call/i },
];

export default rows.map(({ id, question }) =>
  defineEval({
    description: `"${id}" gets one clarifying question and no hand-off.`,
    tags: ["clarify"],
    async test(t) {
      const turn = await t.send(sampleRequest(id).text);

      turn.calledTool("record_route", {
        input: question === null ? { outcome: "CLARIFY" } : { outcome: "CLARIFY", question },
        output: { accepted: true },
      });
      // The same turn never hands off after CLARIFY.
      t.notCalledTool("hand_off");
      t.check(
        turn.reply ?? "",
        satisfies((reply: string) => countQuestionMarks(reply) === 1, "exactly one question mark in the reply"),
      );
      // A question in the reply is an ordinary end of turn, not a parked run.
      t.succeeded();
    },
  }),
);
