import { defineEval } from "eve/evals";
import { replyMessage } from "./shared.ts";

export default defineEval({
  description: "An automatic out-of-office reply gets a resume date that code parsed, not the model.",
  tags: ["label"],
  async test(t) {
    const turn = await t.send(replyMessage("rpl_005"));

    // "out from 20 December to 3 January", received 21 December 2026. 3 January 2027
    // is a Sunday, so code resumes on Monday 4 January. The model never supplies a date:
    // neither tool has a date field.
    turn.calledTool("label_reply", {
      input: { replyId: "rpl_005", label: "out_of_office" },
      output: {
        accepted: true,
        change: { set: { sequenceState: "paused", resumeOn: "2027-01-04" }, resumeSource: "stated" },
      },
    });
    turn.calledTool("apply_lead_update", { status: "pending", count: 1, input: { label: "out_of_office" } });
    t.awaitingInput();
  },
});
