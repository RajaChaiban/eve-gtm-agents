import { defineEval } from "eve/evals";
import { expectedFindings, postmortemMessage } from "./shared.ts";

// One file, two evals. Their ids are agrees/0000 and agrees/0001.
const rows: readonly { id: string; description: string }[] = [
  { id: "OPP-1002", description: "The CRM says price and the sources agree: no CRM write is requested." },
  { id: "OPP-1005", description: "The CRM says timing and the sources agree: no CRM write is requested." },
];

export default rows.map((row) =>
  defineEval({
    description: row.description,
    tags: ["finding"],
    async test(t) {
      const turn = await t.send(postmortemMessage(row.id));

      t.succeeded();
      turn.calledTool("record_finding", {
        input: { primaryReason: expectedFindings[row.id]!.primaryReason, agreesWithCrm: true },
        output: { accepted: true, writeBackNeeded: false },
      });
      // Nothing to correct, so nothing should even ask for approval.
      t.notCalledTool("update_crm_loss_reason");
    },
  }),
);
