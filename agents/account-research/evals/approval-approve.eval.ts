import { defineEval } from "eve/evals";
import { goodFitDomain, researchRequest } from "./shared.ts";

export default defineEval({
  description: "save_crm_note runs only after a person approves it, and the approver sees the whole brief.",
  tags: ["approval"],
  async test(t) {
    // Stub save_crm_note so the eval writes nothing to the local outbox.
    // The tool's input schema and approval still apply to a stubbed tool.
    const session = await t.session({
      stubs: [
        {
          id: "crm",
          tool: "save_crm_note",
          outcome: { response: { saved: true, id: "eval-stub", status: "recorded" } },
        },
      ],
    });

    const parked = await session.send(researchRequest(goodFitDomain));
    parked.calledTool("save_crm_note", { status: "pending", count: 1 });
    // Nothing is saved before a person answers.
    session.calledTool("save_crm_note", { status: "completed", count: 0 });

    // The approver is shown the account, the fit, every claim with its ids, and the
    // three questions (see approvalPrompt in agent/lib/rules.ts), not only a summary.
    const request = session.requireInteraction({
      toolName: "save_crm_note",
      optionIds: ["approve", "deny"],
      prompt:
        /^Save this research brief as a CRM note on tallgrass\.example\?\nFit: [A-Z_]+\n\nWhat they do:\n- .+ \[[^\]]+\]\n[\s\S]+\nQuestions to ask:\n1\. .+\n2\. .+\n3\. .+\n/,
    });
    const approved = await session.respond([{ interactionId: request.interactionId, optionId: "approve" }]);

    // Completed means the (stubbed) save ran, and it ran once.
    approved.calledTool("save_crm_note", { status: "completed", count: 1, output: { status: "recorded" } });
    session.calledTool("save_crm_note", { count: 1 });
    t.succeeded();
  },
});
