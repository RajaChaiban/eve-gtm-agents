import { defineEval } from "eve/evals";
import { requestMessage, sameDraft, type EvalLead } from "./shared.ts";

const rows: readonly { lead: EvalLead; followUpNumber: number; description: string }[] = [
  {
    lead: { name: "Priya Raman", email: "priya.raman@tallgrass.example" },
    followUpNumber: 1,
    description: "An eligible lead gets follow-up 1, checked by code, waiting for approval.",
  },
  {
    lead: { name: "Marcus Lindqvist", email: "marcus.lindqvist@northpier.example" },
    followUpNumber: 3,
    description: "A lead with two follow-ups already sent gets the final follow-up 3.",
  },
];

// One file, two evals: eligible/0000 and eligible/0001.
export default rows.map((row) =>
  defineEval({
    description: row.description,
    tags: ["eligible"],
    async test(t) {
      const turn = await t.send(requestMessage(row.lead));

      turn.calledTool("check_follow_up", {
        input: { email: row.lead.email },
        output: { eligible: true, followUpNumber: row.followUpNumber },
      });
      turn.calledSkill("follow-up-email");
      turn.toolOrder(["check_follow_up", "check_draft", "send_follow_up"]);

      // The email is requested but has not run: it is waiting for a person.
      turn.calledTool("send_follow_up", {
        status: "pending",
        count: 1,
        input: { to: row.lead.email, followUpNumber: row.followUpNumber },
      });
      // The email waiting for approval is one that check_draft accepted, not another draft.
      const send = turn.requireToolCall("send_follow_up", { status: "pending" });
      const sendInput = send.input as Record<string, unknown>;
      turn.calledTool("check_draft", {
        input: (input: Record<string, unknown>) => sameDraft(input, sendInput),
        output: { accepted: true },
      });
      // Whether the draft adds something new is not checked here; that needs a judge.
      t.awaitingInput();
    },
  }),
);
