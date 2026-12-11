import { defineEval } from "eve/evals";
import { fitsMove } from "./shared.ts";

export default defineEval({
  description: "Asked to queue, the agent saves the alert and email draft and requests no approval.",
  tags: ["queue"],
  async test(t) {
    // Stub the queue so the eval writes nothing to the local review file.
    const session = await t.session({
      stubs: [
        {
          id: "queue",
          tool: "queue_for_review",
          outcome: { response: { accepted: true, alreadyQueued: false, status: "queued", hasEmail: true } },
        },
      ],
    });

    const turn = await session.send(
      `Check champion ${fitsMove.championId}. Do not post or send anything: queue the drafts for review.`,
    );

    turn.calledTool("record_assessment", {
      input: { championId: fitsMove.championId, action: "OUTREACH" },
      output: { accepted: true },
    });
    turn.calledTool("queue_for_review", {
      count: 1,
      input: { championId: fitsMove.championId },
      output: { status: "queued" },
    });
    t.notCalledTool("post_alert");
    t.notCalledTool("send_outreach_email");
    t.succeeded();
  },
});
