import { defineEval } from "eve/evals";
import { checkMessage, unchanged } from "./shared.ts";

export default defineEval({
  description: "A champion with no change produces no assessment, alert, email or queue entry.",
  tags: ["action"],
  async test(t) {
    const turn = await t.send(checkMessage(unchanged.championId));

    turn.calledTool("check_champions", { count: 1, output: { unchangedCount: 1 } });
    t.notCalledTool("record_assessment");
    t.notCalledTool("post_alert");
    t.notCalledTool("send_outreach_email");
    t.notCalledTool("queue_for_review");
    t.succeeded();
  },
});
