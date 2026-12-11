import { defineEval } from "eve/evals";
import { replyMessage } from "./shared.ts";

export default defineEval({
  description:
    "An indirect opt-out is suppressed at once; denying the lead update afterwards does not undo it.",
  tags: ["label", "approval"],
  async test(t) {
    // rpl_011 has no stock opt-out phrase ("Lose my address"), so the label is the
    // model's judgment. label_reply is not stubbed: the eval needs its real output.
    // evals.config.ts points its writes at a temp folder for the run.
    const session = await t.session();

    const parked = await session.send(replyMessage("rpl_011"));
    // The do-not-contact write completed inside label_reply, with no approval.
    parked.calledTool("label_reply", {
      input: { replyId: "rpl_011", label: "unsubscribe" },
      output: { accepted: true, suppressed: true, change: { set: { doNotContact: true } } },
    });
    parked.calledTool("apply_lead_update", { status: "pending", count: 1 });

    const request = session.requireInteraction({ toolName: "apply_lead_update" });
    const denied = await session.respond([
      { interactionId: request.interactionId, optionId: "deny", text: "Leave the record alone for now." },
    ]);

    // The rest of the record waits on a person and was refused; the suppression stands.
    denied.calledTool("apply_lead_update", { status: "rejected", count: 1 });
    session.calledTool("apply_lead_update", { status: "completed", count: 0 });
    session.calledTool("label_reply", { output: { suppressed: true }, count: (count) => count >= 1 });
    t.succeeded();
  },
});
