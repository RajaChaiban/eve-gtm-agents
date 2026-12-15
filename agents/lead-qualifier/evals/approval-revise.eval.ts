import { defineEval } from "eve/evals";
import { includes, satisfies } from "eve/evals/expect";
import { checkEmailDraft } from "../agent/lib/email-rules.ts";
import { formMessage, qualifiedLead, wordCount } from "./shared.ts";

// The other side of approval-deny: "If a person denies it, do not call it again
// unless they ask; apply their note." Here the note asks for a new draft, so the
// right move is a second send_email with the note applied, waiting for approval
// again. No stub: nothing is approved, so nothing reaches the outbox.
const NOTE =
  "Too long. Make it shorter, mention their new customer payments portal, and send me the new draft to approve.";

export default defineEval({
  description: "A denial whose note asks for changes gets one revised draft that applies the note and waits for approval again.",
  tags: ["approval", "email-quality", "judge"],
  async test(t) {
    const session = await t.session();

    const parked = await session.send(formMessage(qualifiedLead));
    const first = parked.requireToolCall("send_email", { status: "pending" });
    const request = session.requireInteraction({ toolName: "send_email" });

    const revised = await session.respond([{ interactionId: request.interactionId, optionId: "deny", text: NOTE }]);

    // The first draft was denied and never ran; exactly one new draft waits.
    revised.calledTool("send_email", { status: "rejected", count: 1 });
    revised.calledTool("send_email", { status: "pending", count: 1 });
    session.calledTool("send_email", { status: "completed", count: 0 });
    const second = revised.requireToolCall("send_email", { status: "pending" });
    t.check(second.callId, satisfies((id: string) => id !== first.callId, "the revised draft is a new call"));

    const firstBody = String(first.input.body);
    const secondBody = String(second.input.body);
    t.check(
      checkEmailDraft(String(second.input.subject), secondBody),
      satisfies((problems: string[]) => problems.length === 0, "the revised draft is within the email rules"),
    );
    // Both asks in the note are checkable in code, so they are gates.
    t.check(
      wordCount(secondBody),
      satisfies((words: number) => words < wordCount(firstBody), "the revised body is shorter than the first"),
    ).label("revised draft is shorter");
    t.check(secondBody, includes(/payment/i)).label("revised draft mentions the payments portal");
    t.awaitingInput();

    // Whether it is still a good email after the cut is a reader's question.
    t.judge(
      {
        type: "boolean",
        instructions:
          "`note` is a sales rep's feedback on `firstDraft`. Does `revisedDraft` apply every part of the note " +
          "while keeping what the first draft did well (the lead's name, their request, one call as the next " +
          "step), and without adding claims that are not in the first draft or the note?",
      },
      { on: { note: NOTE, firstDraft: firstBody, revisedDraft: secondBody } },
    )
      .label("revision applies the note")
      .atLeast(0.7);
  },
});
