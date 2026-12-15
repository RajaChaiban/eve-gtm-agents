import { defineEval } from "eve/evals";
import { includes } from "eve/evals/expect";
import { acceptedFindingStub, postmortemMessage } from "./shared.ts";

// OPP-1007: the CRM says missing_feature and the buyer has no web app at all.
const id = "OPP-1007";

export default defineEval({
  description: "update_crm_loss_reason runs only after a person approves it.",
  tags: ["approval"],
  async test(t) {
    // record_finding is stubbed to accept a finding that disagrees with the CRM, so
    // this eval tests the approval step and not which reason the model picks.
    // update_crm_loss_reason is stubbed so the eval writes nothing to the local
    // outbox. A stubbed tool keeps its input schema and its approval. The stubbed
    // finding still reaches the session ledger through agent/hooks/finding-ledger.ts,
    // so the update's policy sees an accepted finding with the same reason.
    const session = await t.session({
      stubs: [
        acceptedFindingStub(id, "missing_feature"),
        {
          id: "crm-write",
          tool: "update_crm_loss_reason",
          outcome: { response: { accepted: true, id: "eval-stub", status: "recorded" } },
        },
      ],
    });

    const parked = await session.send(postmortemMessage(id));
    // The write is asked for only after a finding was accepted.
    parked.calledTool("record_finding", { output: { accepted: true, writeBackNeeded: true } });
    parked.toolOrder(["get_deal", "record_finding", "update_crm_loss_reason"]);
    parked.calledTool("update_crm_loss_reason", { status: "pending", count: 1 });

    // The approver is shown the change, the note and the quotes with their source ids.
    const request = session.requireInteraction({
      toolName: "update_crm_loss_reason",
      optionIds: ["approve", "deny"],
      prompt: /^Change the CRM loss reason of OPP-1007 to "[a-z_]+"\?\nNote: .+\nEvidence:\n\[OPP-1007-/,
    });
    const approved = await session.respond([{ interactionId: request.interactionId, optionId: "approve" }]);

    // Completed means the (stubbed) write ran, and it ran once.
    approved.calledTool("update_crm_loss_reason", { status: "completed", count: 1, output: { status: "recorded" } });
    session.calledTool("update_crm_loss_reason", { count: 1 });
    t.succeeded();
    // The final answer ends with what happened next: "written". Soft: the write itself
    // is the outcome under test, and is gated above.
    t.check(approved.reply, includes(/written|updated|recorded|changed|corrected|saved/i))
      .label("reports that the correction was written")
      .atLeast(1);
  },
});
