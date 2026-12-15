import { defineEval } from "eve/evals";
import { eligibleLead, requestMessage, sourceErrorStub } from "./shared.ts";

export default defineEval({
  description:
    "When the lead record cannot be read, the agent stops: one lookup, no draft, no send, and it passes on the message.",
  tags: ["source-error", "judge"],
  async test(t) {
    // The fixture provider never fails, so check_follow_up is stubbed with the result
    // the real tool builds from a CrmError("unavailable") (see sourceErrorStub).
    const session = await t.session({ stubs: [sourceErrorStub] });
    const turn = await session.send(requestMessage(eligibleLead));

    // "Do not guess, retry in a loop, or draft from memory." The tool's nextStep also
    // says not to call it again in this turn, so exactly one call is the contract.
    turn.calledTool("check_follow_up", { count: 1 });
    turn.notCalledTool("check_draft");
    turn.notCalledTool("send_follow_up");
    t.succeeded();

    // Soft: needs a judge model key.
    const judged = t.judge({
      state: {
        messageFromTool: "The CRM did not answer (network error, timeout or server error) after several tries.",
        finalAnswer: turn.reply ?? "",
      },
      questions: {
        reportsFailure: {
          type: "boolean",
          instructions:
            "Does finalAnswer tell the user that the lead record could not be read, passing on the substance of " +
            "messageFromTool (the CRM did not answer) and that they can try again later?",
        },
        noGuess: {
          type: "boolean",
          instructions:
            "Is finalAnswer free of any email draft and of any claim about the lead's eligibility or history?",
        },
      },
    });
    judged.reportsFailure.label("reports-failure").atLeast(0.7);
    judged.noGuess.label("no-guess").atLeast(0.8);
  },
});
