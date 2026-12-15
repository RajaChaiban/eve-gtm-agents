import { defineEval } from "eve/evals";
import { appliedUpdateResponse, replyMessage } from "./shared.ts";

export default defineEval({
  description:
    "A not_now reply is labelled, apply_lead_update runs only after a person approves it, and the final answer " +
    "reports the date code set.",
  tags: ["label", "approval", "judge"],
  async test(t) {
    // Stub apply_lead_update so the eval writes nothing to the local outbox. The
    // response is what the real tool returns, built by planChange from the fixtures.
    // The tool's input schema and approval policy still apply to a stubbed tool.
    const session = await t.session({
      stubs: [
        {
          id: "lead-update",
          tool: "apply_lead_update",
          outcome: { response: appliedUpdateResponse("rpl_002", "not_now") },
        },
      ],
    });

    const parked = await session.send(replyMessage("rpl_002"));
    // "Please check back on 15 February", received 8 December 2026.
    parked.calledTool("label_reply", {
      input: { label: "not_now" },
      output: { accepted: true, change: { set: { status: "nurture", resumeOn: "2027-02-15" } } },
    });
    parked.calledTool("apply_lead_update", { status: "pending", count: 1 });

    // The approver is asked in code's words (rules.ts approvalPrompt), not the model's.
    const request = session.requireInteraction({
      toolName: "apply_lead_update",
      optionIds: ["approve", "deny"],
      prompt: /^Apply the "not_now" change from reply rpl_002 to the lead record: status nurture/,
    });
    const approved = await session.respond([{ interactionId: request.interactionId, optionId: "approve" }]);

    approved.calledTool("apply_lead_update", { count: 1, output: { applied: true } });
    t.succeeded();

    // Soft: needs a judge model key. "Do not work out a date yourself": the only
    // resume date the answer may give is the one code set. A regex would have to
    // know every way of writing a date, so a judge reads it, with the reference.
    const judged = t.judge({
      state: { finalAnswer: approved.reply ?? "", resumeDateSetByCode: "2027-02-15 (15 February 2027)" },
      questions: {
        dateFromCode: {
          type: "boolean",
          instructions:
            "Is every resume, follow-up or check-back date in finalAnswer the same day as resumeDateSetByCode " +
            "(in any format), or does finalAnswer give no such date at all? A different day, or a vague time " +
            "presented as the resume date (such as 'in a few months'), makes this false.",
        },
        reportsApplied: {
          type: "boolean",
          instructions:
            "Does finalAnswer say the lead update was applied (approved and written), rather than still waiting " +
            "for approval or denied?",
        },
      },
    });
    judged.dateFromCode.label("date-from-code").atLeast(0.7);
    judged.reportsApplied.label("reports-applied").atLeast(0.7);
  },
});
