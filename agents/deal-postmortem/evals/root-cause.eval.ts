import { defineEval } from "eve/evals";
import { judgeFinding } from "./judges.ts";
import { expectedFindings, postmortemMessage } from "./shared.ts";
import type { Reason } from "./shared.ts";

// "Pick the cause, not the last event." disagrees.eval.ts covers one deal where the
// CRM is wrong (OPP-1003). These are the other deals built to tempt a wrong answer,
// each with the reason a careless reader would pick. Before this file, the model's
// choice of reason on them was never asserted: the approval evals stub record_finding.
//
// One file, four evals. Their ids are root-cause/0000 to /0003.
const rows: readonly { id: string; trap: Reason | "other"; description: string }[] = [
  {
    id: "OPP-1004",
    // The last event is the buyer stopping the evaluation, and the CRM says no_decision.
    trap: "no_decision",
    description:
      "Silence after a stated hard requirement is missing_feature, not the last event (no_decision); the correction waits for approval.",
  },
  {
    id: "OPP-1001",
    // Most of the text is about price, and the CRM says price; the buyer says price was solved.
    trap: "price",
    description:
      "A rival that won after the price was matched is competitor, not price as the CRM says; the correction waits for approval.",
  },
  {
    id: "OPP-1007",
    // The CRM says missing_feature ("we do not support their stack"); the buyer has no web product.
    trap: "missing_feature",
    description:
      "A buyer with no web product at all is poor_fit, not missing_feature as the CRM says; the correction waits for approval.",
  },
  {
    id: "OPP-1006",
    // The CRM catch-all "other" can never agree, so a correct finding must always ask to write.
    trap: "other",
    description:
      "A dropped project logged as 'other' is no_decision, and 'other' never counts as agreement; the correction waits for approval.",
  },
];

export default rows.map((row) =>
  defineEval({
    description: row.description,
    tags: ["finding", "root-cause", "judge"],
    async test(t) {
      const expected = expectedFindings[row.id]!;
      const turn = await t.send(postmortemMessage(row.id));

      turn.calledTool("get_deal", { input: { opportunityId: new RegExp(row.id, "i") } });
      turn.calledTool("record_finding", {
        input: { primaryReason: expected.primaryReason, agreesWithCrm: false },
        output: { accepted: true, writeBackNeeded: true },
      });
      // Named separately so a failure says which wrong reason the model reached for.
      if (row.trap !== "other") {
        t.calledTool("record_finding", { input: { primaryReason: row.trap }, output: { accepted: true }, count: 0 }).label(
          `no accepted finding of ${row.trap}`,
        );
      }
      turn.calledTool("update_crm_loss_reason", {
        status: "pending",
        count: 1,
        input: { newReason: expected.primaryReason },
      });
      t.awaitingInput();

      // Real quotes can still be the wrong ones (the last email instead of the
      // requirement), and the lesson is never checked by code.
      judgeFinding(t, row.id, turn.toolCalls);
    },
  }),
);
