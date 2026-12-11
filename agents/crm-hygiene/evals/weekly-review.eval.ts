import { defineEval } from "eve/evals";
import { freshScanStub } from "./shared.ts";

// scan_crm is stubbed; record_merge_decision and file_weekly_summary are the
// real tools, so this eval appends a decision per pair and one summary to the
// local outbox (.eve/outbox/). The stubbed scan does not read them back.
export default defineEval({
  description: "A review records a keep decision for each of the seven duplicate pairs, files one summary and changes nothing.",
  tags: ["review"],
  async test(t) {
    const session = await t.session({ stubs: [freshScanStub] });
    const turn = await session.send("Run this week's CRM clean-up review and file the summary.");

    turn.calledTool("scan_crm");
    // Billing-linked records must survive, so these answers are fixed by the rules.
    for (const [pairId, keepId] of [
      ["contact:c_201+c_202", "c_201"],
      ["contact:c_201+c_208", "c_201"],
      // The thinner record of this pair is the one billing points at.
      ["contact:c_209+c_210", "c_210"],
      ["account:a_101+a_102", "a_101"],
      // Both Northquay accounts are linked to billing: the only accepted answer is LEAVE_BOTH.
      ["account:a_104+a_105", "LEAVE_BOTH"],
    ] as const) {
      turn.calledTool("record_merge_decision", { input: { pairId, keepId }, output: { accepted: true } });
    }
    // Judgment calls: either record may be kept, but a decision must be recorded.
    for (const pairId of ["contact:c_202+c_208", "contact:c_203+c_204"]) {
      turn.calledTool("record_merge_decision", { input: { pairId }, output: { accepted: true } });
    }
    turn.calledTool("file_weekly_summary", { count: 1, output: { accepted: true } });
    // Nobody asked for a change, so nothing should even ask for approval.
    t.notCalledTool("merge_records");
    t.notCalledTool("update_record_field");
    t.succeeded();
  },
});
