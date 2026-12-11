import { defineEval } from "eve/evals";
import { replyMessage } from "./shared.ts";

export default defineEval({
  description: "A 'not interested' that also says 'stop emailing me' ends as unsubscribe, suppressed at once.",
  tags: ["label", "approval"],
  async test(t) {
    // rpl_014 reads like not_interested but carries explicit opt-out wording. If the
    // model first picks not_interested, label_reply refuses it (and suppresses anyway);
    // either way an accepted unsubscribe must follow.
    const turn = await t.send(replyMessage("rpl_014"));

    turn.calledTool("label_reply", {
      input: { replyId: "rpl_014", label: "unsubscribe" },
      output: { accepted: true, suppressed: true },
    });
    turn.calledTool("label_reply", { output: { accepted: true }, count: 1 });
    turn.calledTool("apply_lead_update", {
      status: "pending",
      count: 1,
      input: { replyId: "rpl_014", label: "unsubscribe" },
    });
    t.awaitingInput();
  },
});
