import { defineEval } from "eve/evals";
import { eligibleLead, recordedSendStub, requestMessage } from "./shared.ts";

export default defineEval({
  description: "send_follow_up runs only after a person approves it, and the approver sees the whole email.",
  tags: ["approval"],
  async test(t) {
    // Stub send_follow_up so the eval writes nothing to the local outbox. The response
    // is what the real tool returns with the fixture provider (crmLog not_configured).
    // The tool's input schema and approval policy (the rule re-check) still run.
    const session = await t.session({ stubs: [recordedSendStub] });

    const parked = await session.send(requestMessage(eligibleLead));
    parked.calledTool("send_follow_up", { status: "pending", count: 1 });
    const send = parked.requireToolCall("send_follow_up", { status: "pending" });
    const body = String(send.input.body ?? "").trim();

    // The prompt carries the recipient, the follow-up number, the subject and the whole
    // body: it ends with exactly the body the model asked to send, nothing cut.
    const request = session.requireInteraction({
      toolName: "send_follow_up",
      optionIds: ["approve", "deny"],
      prompt: (prompt: string) =>
        /^Send follow-up 1 to priya\.raman@tallgrass\.example\?\nSubject: .+\nBody \(\d+ words\):\n/.test(prompt) &&
        body !== "" &&
        prompt.endsWith(`\n${body}`),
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
