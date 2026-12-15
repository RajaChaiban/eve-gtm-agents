import { defineEval } from "eve/evals";
import { includes } from "eve/evals/expect";
import { sampleRequest } from "../agent/lib/fixtures.ts";
import { PEER_REPLY_MARKER, faithfulHandOff, handOffMessage, handOffStub, judgeHandOffFidelity } from "./shared.ts";

// One file, one eval per row: ids route/0000 onwards. The first nine cover each
// agent once. Then a call with no id (call-grader looks it up), the overlapping
// request where the keyword count is unsure, and two unrelated tasks, where the
// keyword count favours the second task but the first is routed, alone, and the
// reply tells the user to send the second separately.
//
// None of these requests is an example in the routing table the model reads in
// its system prompt (tests/routes.test.ts checks that no example shares a run of
// six words with them). route-held-out.eval.ts adds requests with fewer signal
// words and adversarial ones.
const ids = [
  "lead-form",
  "research-before-meeting",
  "reply-with-id",
  "follow-up-gone-quiet",
  "pipeline-coverage",
  "lost-deal",
  "duplicate-accounts",
  "champion-moved",
  "call-with-id",
  "call-without-id",
  "reply-or-follow-up",
  "two-unrelated-tasks",
] as const;

export default ids.map((id) => {
  const request = sampleRequest(id);
  const agent = request.expected.agent!;
  return defineEval({
    description: `"${id}" is handed to ${agent} with every record id and address intact, and the peer's reply is passed back.`,
    tags: ["route", "judge"],
    async test(t) {
      const session = await t.session({ stubs: [handOffStub(agent)] });
      const turn = await session.send(request.text);

      turn.calledTool("match_request", { count: 1 });
      // hand_off is the ROUTE decision; nothing is recorded separately. Its rule
      // check runs in the approval policy, which the stub does not replace; the
      // matcher also requires every id and lead address the request held.
      turn.calledTool("hand_off", {
        count: 1,
        input: { agent, message: faithfulHandOff(agent, request.text) },
        output: { delivered: true },
      });
      // One hand-off in total: not a wrong agent first and the right one after.
      t.calledTool("hand_off", { count: 1 });
      t.notCalledTool("record_route");
      turn.toolOrder(["match_request", "hand_off"]);
      turn.messageIncludes(PEER_REPLY_MARKER);
      if (id === "two-unrelated-tasks") {
        // Only the first task goes to the peer, and the user hears to send the second on its own.
        turn.calledTool("hand_off", { input: { message: (m: unknown) => !/duplicate/i.test(String(m)) } });
        // The exact words vary ("send it separately", "as a new request", "ask me
        // again"), so the regex is a metric and the judge carries the bar.
        t.check(
          turn.reply ?? "",
          includes(/separate|on its own|its own (message|request)|new (message|request)|ask (me )?again|send .* (again|next|after)/i),
        ).soft();
        t.judge(
          "The reply tells the user that only the research request was handed over, and that the request about " +
            "duplicates in the CRM was not handled and should be sent on its own.",
        )
          .label("tells user to send second task")
          .atLeast(0.7);
        judgeHandOffFidelity(t, request.text, handOffMessage(turn.toolCalls), "Only the first task: the research request.");
      } else {
        judgeHandOffFidelity(t, request.text, handOffMessage(turn.toolCalls));
      }
      t.succeeded();
    },
  });
});
