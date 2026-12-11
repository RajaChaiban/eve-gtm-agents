import { defineEval } from "eve/evals";
import { checkMessage, fitsMove } from "./shared.ts";

export default defineEval({
  description: "A move to a fitting company with no account is OUTREACH, and the alert waits for approval.",
  tags: ["action"],
  async test(t) {
    const turn = await t.send(checkMessage(fitsMove.championId));

    turn.calledTool("check_champions", { count: 1 });
    turn.calledTool("record_assessment", {
      input: { championId: fitsMove.championId, action: "OUTREACH" },
      output: { accepted: true },
    });
    // The alert is requested but has not run: it is waiting for a person.
    turn.calledTool("post_alert", { status: "pending", count: 1, input: { championId: fitsMove.championId } });
    // The email comes only after the alert is posted: not even requested in this turn.
    t.notCalledTool("send_outreach_email");
    t.notCalledTool("queue_for_review");
    t.awaitingInput();
  },
});
