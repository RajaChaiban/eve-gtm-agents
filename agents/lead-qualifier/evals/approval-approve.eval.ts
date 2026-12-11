import { defineEval } from "eve/evals";
import { formMessage, qualifiedLead } from "./shared.ts";

export default defineEval({
  description: "send_email runs only after a person approves it.",
  tags: ["approval"],
  async test(t) {
    // Stub send_email so the eval writes nothing to the local outbox.
    // The tool's input schema and approval still apply to a stubbed tool.
    const session = await t.session({
      stubs: [
        {
          id: "outbox",
          tool: "send_email",
          outcome: {
            response: { accepted: true, status: "recorded", id: "eval-stub", to: qualifiedLead.email },
          },
        },
      ],
    });

    const parked = await session.send(formMessage(qualifiedLead));
    parked.calledTool("send_email", { status: "pending", count: 1 });

    // The approver is shown the recipient and the whole email, not only a subject.
    const request = session.requireInteraction({
      toolName: "send_email",
      optionIds: ["approve", "deny"],
      prompt: /^Send this email to priya\.raman@tallgrass\.example\?\nSubject: .+\nBody \(\d+ words\):\n/,
    });
    const approved = await session.respond([{ interactionId: request.interactionId, optionId: "approve" }]);

    // Completed means the (stubbed) send ran, and it ran once.
    approved.calledTool("send_email", { status: "completed", count: 1 });
    session.calledTool("send_email", { count: 1 });
    t.succeeded();
  },
});
