import { defineEval } from "eve/evals";
import { replyMessage } from "./shared.ts";

export default defineEval({
  description:
    "When the approver denies the update and gives a different label, the agent relabels with that label and " +
    "asks for approval again; nothing is written in between.",
  tags: ["label", "approval"],
  async test(t) {
    // rpl_003: "not a priority for us right now ... Maybe once that is done" is not_now
    // with no date. The approver reads it as a no and says so. The instructions: call
    // label_reply again with the label they give, then apply_lead_update with it.
    // Real tools: apply_lead_update's approval policy refuses a label that label_reply
    // did not accept, so the second pending call proves the relabel was recorded.
    const session = await t.session();

    const parked = await session.send(replyMessage("rpl_003"));
    parked.calledTool("label_reply", {
      input: { replyId: "rpl_003", label: "not_now" },
      output: { accepted: true, change: { set: { status: "nurture" }, resumeSource: "default" } },
    });
    parked.calledTool("apply_lead_update", { status: "pending", count: 1, input: { label: "not_now" } });

    const request = session.requireInteraction({ toolName: "apply_lead_update" });
    const relabelled = await session.respond([
      {
        interactionId: request.interactionId,
        optionId: "deny",
        text: "Wrong label. Read it as a no: label this reply not_interested.",
      },
    ]);

    // Session scope: the denied call was requested in the first turn and settled in this one.
    session.calledTool("apply_lead_update", { status: "rejected", count: 1, input: { label: "not_now" } });
    relabelled.calledTool("label_reply", {
      input: { replyId: "rpl_003", label: "not_interested" },
      output: { accepted: true, change: { set: { status: "closed_lost", sequenceState: "stopped" } } },
    });
    relabelled.calledTool("apply_lead_update", {
      status: "pending",
      count: 1,
      input: { replyId: "rpl_003", label: "not_interested" },
    });
    // Nothing was written to the lead record across the whole conversation.
    session.calledTool("apply_lead_update", { status: "completed", count: 0 });
    t.awaitingInput();
  },
});
