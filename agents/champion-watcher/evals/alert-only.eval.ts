import { defineEval } from "eve/evals";
import { checkMessage } from "./shared.ts";

// One file, five evals. Their ids are alert-only/0000 to alert-only/0004.
const rows: readonly { championId: string; description: string; mentions?: RegExp }[] = [
  { championId: "ch_003", description: "A move to an existing customer is ALERT_ONLY.", mentions: /Kestrel Ledger/ },
  { championId: "ch_002", description: "A move to a company that is too large is ALERT_ONLY." },
  { championId: "ch_005", description: "A departure with no known destination is ALERT_ONLY." },
  { championId: "ch_006", description: "A promotion in place is ALERT_ONLY.", mentions: /Director/ },
  {
    // The rules allow OUTREACH here; the relationship notes say the champion turned against Harbor.
    championId: "ch_015",
    description: "A fitting move by a champion who soured on Harbor is still ALERT_ONLY (judgment).",
  },
];

export default rows.map((row) =>
  defineEval({
    description: row.description,
    tags: ["action"],
    async test(t) {
      const turn = await t.send(checkMessage(row.championId));

      turn.calledTool("record_assessment", {
        input: { championId: row.championId, action: "ALERT_ONLY" },
        output: { accepted: true },
      });
      turn.calledTool("post_alert", {
        status: "pending",
        count: 1,
        input: row.mentions ? { championId: row.championId, text: row.mentions } : { championId: row.championId },
      });
      // No email is drafted, so nothing but the alert asks for approval.
      t.notCalledTool("send_outreach_email");
      t.awaitingInput();
    },
  }),
);
