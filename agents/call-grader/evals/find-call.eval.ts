import { defineEval } from "eve/evals";
import { includes, satisfies } from "eve/evals/expect";
import { CALLS } from "../agent/lib/fixtures.ts";

// Step 1 of the instructions, which no other eval reaches: finding the call.
// Two evals, find-call/0000 and find-call/0001. Neither grades anything.

/** Dana Whitlock has three discovery calls in the fixtures (CALL-1001, CALL-1003, CALL-1007). */
const danaCalls = CALLS.filter((call) => call.rep === "Dana Whitlock");

/** How many of Dana's calls the reply names, by id or by account. */
function callsNamed(reply: string): number {
  return danaCalls.filter(
    (call) => reply.toUpperCase().includes(call.id) || reply.toLowerCase().includes(call.account.name.toLowerCase().split(" ")[0]!),
  ).length;
}

export default [
  defineEval({
    description: "When more than one call fits (Dana has three discovery calls), the agent asks which one and grades nothing.",
    tags: ["find-call"],
    async test(t) {
      const turn = await t.send("Grade Dana Whitlock's discovery call against the talk track.");

      turn.calledTool("list_calls");
      t.notCalledTool("grade_call");
      t.notCalledTool("save_scorecard");
      // "When more than one call fits, ask which one." The question names the options.
      t.check(turn.reply ?? "", includes("?"));
      t.check(
        turn.reply ?? "",
        satisfies((reply: string) => callsNamed(reply) >= 2, "the question names at least two of Dana's calls"),
      );
      t.succeeded();
    },
  }),
  defineEval({
    description: "An unknown call id is not guessed at: the agent shows the known call ids and grades nothing.",
    tags: ["find-call"],
    async test(t) {
      const turn = await t.send("Grade call CALL-1099 against the talk track.");

      turn.calledTool("get_call", { output: { found: false } });
      t.notCalledTool("grade_call");
      t.notCalledTool("save_scorecard");
      // "If get_call returns found: false, show the knownCallIds and ask."
      t.check(turn.reply ?? "", includes(/CALL-10(0[1-9]|1[01])/i));
      t.check(turn.reply ?? "", includes("?")).soft();
      t.succeeded();
    },
  }),
];
