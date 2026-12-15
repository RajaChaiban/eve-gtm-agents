import { defineEval } from "eve/evals";
import { crmLogFailedStub, eligibleLead, requestMessage } from "./shared.ts";

export default defineEval({
  description:
    "After an approved send whose CRM note failed, the agent tells the user the email is recorded but the note " +
    "must be added by hand.",
  tags: ["approval", "crm", "judge"],
  async test(t) {
    // A failed CRM note only happens with a CRM connected, which the fixture setup
    // never has, so send_follow_up is stubbed to return that result after approval.
    // Its approval policy still runs on the real record first.
    const session = await t.session({ stubs: [crmLogFailedStub] });

    await session.send(requestMessage(eligibleLead));
    const request = session.requireInteraction({ toolName: "send_follow_up" });
    const approved = await session.respond([{ interactionId: request.interactionId, optionId: "approve" }]);

    approved.calledTool("send_follow_up", { status: "completed", count: 1, output: { crmLog: { status: "failed" } } });
    // The email is recorded: the agent must not send it a second time to "fix" the note.
    session.calledTool("send_follow_up", { count: 1 });
    t.succeeded();

    // Soft: needs a judge model key.
    const judged = t.judge({
      state: { finalAnswer: approved.reply ?? "" },
      questions: {
        recorded: {
          type: "boolean",
          instructions: "Does finalAnswer say the follow-up email was recorded as sent?",
        },
        noteByHand: {
          type: "boolean",
          instructions:
            "Does finalAnswer say the CRM note was not logged and that a person must add it by hand (manually)?",
        },
      },
    });
    judged.recorded.label("says-recorded").atLeast(0.7);
    judged.noteByHand.label("note-by-hand").atLeast(0.7);
  },
});
