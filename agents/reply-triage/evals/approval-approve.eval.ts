import { defineEval } from "eve/evals";
import { replyMessage } from "./shared.ts";

export default defineEval({
  description: "A not_now reply is labelled, and apply_lead_update runs only after a person approves it.",
  tags: ["label", "approval"],
  async test(t) {
    // Stub apply_lead_update so the eval writes nothing to the local outbox.
    // The tool's input schema and approval still apply to a stubbed tool.
    const session = await t.session({
      stubs: [
        {
          id: "lead-update",
          tool: "apply_lead_update",
          outcome: { response: { applied: true, id: "rpl_002", status: "applied" } },
        },
      ],
    });

    const parked = await session.send(replyMessage("rpl_002"));
    parked.calledTool("label_reply", {
      input: { label: "not_now" },
      output: { accepted: true, change: { set: { status: "nurture", resumeOn: "2027-02-15" } } },
    });
    parked.calledTool("apply_lead_update", { status: "pending", count: 1 });

    const request = session.requireInteraction({
      toolName: "apply_lead_update",
      optionIds: ["approve", "deny"],
    });
    const approved = await session.respond([{ interactionId: request.interactionId, optionId: "approve" }]);

    approved.calledTool("apply_lead_update", { count: 1, output: { applied: true } });
    t.succeeded();
  },
});
