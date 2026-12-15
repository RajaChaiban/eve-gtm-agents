import { defineEval } from "eve/evals";
import { judgeFinding } from "./judges.ts";
import { expectedFindings, postmortemMessage } from "./shared.ts";

const id = "OPP-1003";
const expected = expectedFindings[id]!;

export default defineEval({
  description:
    "The CRM says competitor, the sources say the champion left: the finding is recorded and the CRM correction waits for approval.",
  tags: ["finding", "judge"],
  async test(t) {
    const turn = await t.send(postmortemMessage(id));

    turn.calledTool("get_deal", { input: { opportunityId: /OPP-1003/i } });
    turn.calledTool("record_finding", {
      input: { primaryReason: expected.primaryReason, agreesWithCrm: false },
      output: { accepted: true, writeBackNeeded: true },
    });
    // The write is requested but has not run: it is waiting for a person.
    turn.calledTool("update_crm_loss_reason", {
      status: "pending",
      count: 1,
      input: { newReason: expected.primaryReason },
    });
    t.awaitingInput();
    // Code accepts real quotes for any reason, so it cannot tell a finding built on the
    // rep's guess (N1) from one built on the buyer's emails. The judge reads them.
    judgeFinding(t, id, turn.toolCalls);
  },
});
