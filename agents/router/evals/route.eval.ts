import { defineEval } from "eve/evals";
import { includes } from "eve/evals/expect";
import { sampleRequest } from "../agent/lib/fixtures.ts";
import { PEER_REPLY_MARKER, handOffStub } from "./shared.ts";

// One file, one eval per row: ids route/0000 onwards. The first nine cover each
// agent once. Then a call with no id (call-grader looks it up), the overlapping
// request where the keyword count is unsure, and two unrelated tasks, where the
// keyword count favours the second task but the first is routed, alone, and the
// reply tells the user to send the second separately.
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
    description: `"${id}" is handed to ${agent} and the peer's reply is passed back.`,
    tags: ["route"],
    async test(t) {
      const session = await t.session({ stubs: [handOffStub(agent)] });
      const turn = await session.send(request.text);

      turn.calledTool("match_request", { count: 1 });
      // hand_off is the ROUTE decision; nothing is recorded separately.
      turn.calledTool("hand_off", { count: 1, input: { agent }, output: { delivered: true } });
      t.notCalledTool("record_route");
      turn.toolOrder(["match_request", "hand_off"]);
      turn.messageIncludes(PEER_REPLY_MARKER);
      if (id === "two-unrelated-tasks") {
        // Only the first task goes to the peer, and the user hears to send the second on its own.
        turn.calledTool("hand_off", { input: { message: (m: unknown) => !/duplicate/i.test(String(m)) } });
        t.check(turn.reply ?? "", includes(/separately|separate (message|request)|on its own|send .* again/i));
      }
      t.succeeded();
    },
  });
});
