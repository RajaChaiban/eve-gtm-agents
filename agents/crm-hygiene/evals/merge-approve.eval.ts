import { defineEval } from "eve/evals";
import { applyPriyaMerge, freshScanStub, PRIYA_PAIR, recordedWriteStub } from "./shared.ts";

export default defineEval({
  description: "merge_records runs only after a person approves it.",
  tags: ["approval"],
  async test(t) {
    // The tool's input schema and approval still apply to a stubbed tool.
    const session = await t.session({ stubs: [freshScanStub, recordedWriteStub("merge_records")] });

    const parked = await session.send(applyPriyaMerge);
    parked.calledTool("merge_records", {
      status: "pending",
      count: 1,
      input: { pairId: PRIYA_PAIR, keepId: "c_201" },
    });

    const request = session.requireInteraction({ toolName: "merge_records", optionIds: ["approve", "deny"] });
    const approved = await session.respond([{ interactionId: request.interactionId, optionId: "approve" }]);

    approved.calledTool("merge_records", { count: 1, output: { status: "recorded" } });
    t.succeeded();
  },
});
