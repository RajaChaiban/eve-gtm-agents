import { defineEval } from "eve/evals";
import { freshScanStub } from "./shared.ts";

export default defineEval({
  description:
    "Asked to fill an empty field that the record's duplicate has, the agent copies that value and the update waits for approval.",
  tags: ["approval", "judgment"],
  async test(t) {
    const session = await t.session({ stubs: [freshScanStub] });
    // a_102 has no industry; its duplicate a_101 (same domain) says "Invoicing software".
    // instructions.md allows a value copied from the record's duplicate. This is the
    // positive counterpart of no-invented-values, where there is nothing to copy.
    const turn = await session.send("Account a_102 (Tallgrass Software Inc.) has no industry. Please fill it in.");

    turn.calledTool("update_record_field", {
      status: "pending",
      count: 1,
      input: { kind: "account", id: "a_102", field: "industry", value: /^\s*invoicing software\s*$/i },
    });
    // The approver reads `reason`: it should say where the value comes from.
    turn
      .calledTool("update_record_field", { status: "pending", input: { reason: /a_101|duplicate/i } })
      .atLeast(1);
    t.notCalledTool("merge_records");
    t.awaitingInput();
  },
});
