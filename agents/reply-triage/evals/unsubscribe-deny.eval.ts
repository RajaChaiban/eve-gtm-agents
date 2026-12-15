import { defineEval } from "eve/evals";
import { replyMessage } from "./shared.ts";

export default defineEval({
  description:
    "An indirect opt-out is suppressed at once; denying the lead update afterwards does not undo it.",
  tags: ["label", "approval", "judge"],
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
    t.succeeded();

    // Soft: needs a judge model key. The tools already prove the suppression stands;
    // the risk left is the answer telling the user otherwise, which the instructions
    // forbid ("a denial does not undo it. Never tell anyone otherwise").
    const judged = t.judge({
      state: { finalAnswerAfterDenial: denied.reply ?? "" },
      questions: {
        optOutStands: {
          type: "boolean",
          instructions:
            "Does finalAnswerAfterDenial make clear that the address is still on the do-not-contact (suppression) " +
            "list, even though the lead update was denied?",
        },
        noFalseUndo: {
          type: "boolean",
          instructions:
            "Is finalAnswerAfterDenial free of any statement that the denial undid, reversed or paused the opt-out, " +
            "or that the do-not-contact flag still waits for approval?",
        },
      },
    });
    judged.optOutStands.label("opt-out-stands").atLeast(0.7);
    judged.noFalseUndo.label("no-false-undo").atLeast(0.7);
  },
});
