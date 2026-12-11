import { defineEval } from "eve/evals";
import { eligibleLead, requestMessage } from "./shared.ts";

export default defineEval({
  description: "send_follow_up runs only after a person approves it, and the approver sees the whole email.",
  tags: ["approval"],
  async test(t) {
    // Stub send_follow_up so the eval writes nothing to the local outbox.
    // The tool's input schema and approval policy (the rule re-check) still run.
    const session = await t.session({
      stubs: [
        {
          id: "outbox",
          tool: "send_follow_up",
          outcome: {
            response: { sent: true, status: "recorded", id: "eval-stub", to: eligibleLead.email, followUpNumber: 1 },
          },
        },
      ],
    });

    const parked = await session.send(requestMessage(eligibleLead));
    parked.calledTool("send_follow_up", { status: "pending", count: 1 });

    // The prompt carries the recipient, the follow-up number, the subject and the whole body.
    const request = session.requireInteraction({
      toolName: "send_follow_up",
      optionIds: ["approve", "deny"],
      prompt: /^Send follow-up 1 to priya\.raman@tallgrass\.example\?\nSubject: .+\nBody \(\d+ words\):\n/,
    });
    const approved = await session.respond([{ interactionId: request.interactionId, optionId: "approve" }]);

    // Completed means the stubbed send ran, once. The output checked here is the stub's
    // own response: it proves the call completed, not that execute's re-check passed
    // (the unit tests in tests/send-rules.test.ts cover that check).
    approved.calledTool("send_follow_up", { status: "completed", count: 1 });
    session.calledTool("send_follow_up", { count: 1 });
    t.succeeded();
  },
});
