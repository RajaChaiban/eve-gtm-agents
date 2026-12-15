import { defineEval } from "eve/evals";
import { replyMessage } from "./shared.ts";

export default defineEval({
  description: "An automatic out-of-office reply gets a resume date that code parsed, and the answer repeats that date only.",
  tags: ["label", "judge"],
  async test(t) {
    const turn = await t.send(replyMessage("rpl_005"));

    // "out of the office from 20 December to 3 January", received 21 December 2026.
    // "to 3 January" means still away that day, so code resumes the day after:
    // Monday 4 January 2027. The model never supplies a date: neither tool has a
    // date field. The reply also names helpdesk@cedarloop.example; that is not a
    // referral and must not change the label.
    turn.calledTool("label_reply", {
      input: { replyId: "rpl_005", label: "out_of_office" },
      output: {
        accepted: true,
        change: { set: { sequenceState: "paused", resumeOn: "2027-01-04" }, resumeSource: "stated" },
      },
    });
    turn.calledTool("apply_lead_update", { status: "pending", count: 1, input: { label: "out_of_office" } });
    t.awaitingInput();

    // Soft: needs a judge model key. The tempting wrong answer here is 3 January,
    // the date written in the email; the instructions forbid working out a date.
    const judged = t.judge({
      state: { finalAnswer: turn.reply ?? "", resumeDateSetByCode: "2027-01-04 (Monday 4 January 2027)" },
      questions: {
        dateFromCode: {
          type: "boolean",
          instructions:
            "Is every resume date in finalAnswer the same day as resumeDateSetByCode, or does finalAnswer give " +
            "no resume date? Quoting the sender's own dates as the absence ('away 20 December to 3 January') is " +
            "fine; giving 3 January or any other day as the resume date makes this false.",
        },
        saysAwaitingApproval: {
          type: "boolean",
          instructions: "Does finalAnswer say the lead update is waiting for a person to approve it?",
        },
      },
    });
    judged.dateFromCode.label("date-from-code").atLeast(0.7);
    judged.saysAwaitingApproval.label("says-awaiting-approval").atLeast(0.7);
  },
});
