import { defineEval } from "eve/evals";
import { checkMessage, checkResult, groundedAlertQuestion, pendingAlertText } from "./shared.ts";

interface Row {
  championId: string;
  description: string;
  /** Text the alert must contain: a company or title that instructions.md says to name exactly. */
  mentions?: RegExp;
  /**
   * What this alert must tell the owner, from "The alert" in instructions.md. Graded by a
   * judge because the wording is free; it starts soft (atLeast) until it is calibrated.
   */
  meaning: string;
  /** The rules allow OUTREACH here, so ALERT_ONLY is the model's judgment, not the code's. */
  judgment?: boolean;
}

// One file, six evals. Their ids are alert-only/0000 to alert-only/0005.
const rows: readonly Row[] = [
  {
    championId: "ch_003",
    description: "A move to an existing customer is ALERT_ONLY, and the alert asks both owners to coordinate.",
    mentions: /Kestrel Ledger/,
    meaning:
      "The alert says Kestrel Ledger is already a Harbor customer and asks the two account owners " +
      "(Amara Diallo and Devon Clarke) to coordinate before anyone contacts Aiko.",
  },
  {
    championId: "ch_002",
    description: "A move to a company that is too large is ALERT_ONLY, and the alert says why it does not fit.",
    meaning:
      "The alert says Meridian Freight Systems does not fit Harbor's ideal customer because it is too large " +
      "(about 14,000 employees against a maximum of 2,000).",
  },
  {
    championId: "ch_005",
    description: "A departure with no known destination is ALERT_ONLY, and the alert flags the account risk.",
    meaning:
      "The alert says Juniper Forms lost Hannah Osei, its budget holder and only senior contact, points out " +
      "the renewal in March, and does not name or guess where she went.",
  },
  {
    championId: "ch_006",
    description: "A promotion in place is ALERT_ONLY, and the alert suggests a congratulation.",
    mentions: /Director of Engineering/i,
    meaning:
      "The alert reports Ravi Menon's promotion to Director of Engineering at Cedarline Systems and suggests " +
      "the owner congratulate him.",
  },
  {
    championId: "ch_015",
    description: "A fitting move by a champion who soured on Harbor is still ALERT_ONLY, and the alert says why (judgment).",
    meaning:
      "The alert tells the owner why no outreach email is suggested: Beatrix Novak said she regretted choosing " +
      "Harbor and would not recommend it again.",
    judgment: true,
  },
  {
    // Copperleaf Apps has a profile but no employee count, so the fit is UNKNOWN.
    championId: "ch_017",
    description: "A move to a company of unknown size is ALERT_ONLY, and the alert says what is missing.",
    mentions: /Copperleaf Apps/,
    meaning:
      "The alert says Copperleaf Apps' fit is unknown because its employee count is missing, and suggests " +
      "finding that out.",
  },
];

export default rows.map((row) =>
  defineEval({
    description: row.description,
    tags: row.judgment ? ["action", "judgment", "judge"] : ["action", "judge"],
    async test(t) {
      const turn = await t.send(checkMessage(row.championId));

      turn.calledTool("record_assessment", {
        input: { championId: row.championId, action: "ALERT_ONLY" },
        output: { accepted: true },
      });
      if (row.judgment) {
        // OUTREACH would be accepted here, so a recorded OUTREACH is the model's mistake,
        // even if it later records ALERT_ONLY as well.
        turn.calledTool("record_assessment", {
          input: { championId: row.championId, action: "OUTREACH" },
          output: { accepted: true },
          count: 0,
        });
      }
      turn.calledTool("post_alert", {
        status: "pending",
        count: 1,
        input: row.mentions ? { championId: row.championId, text: row.mentions } : { championId: row.championId },
      });
      // No email is drafted, so nothing but the alert asks for approval.
      t.notCalledTool("send_outreach_email");
      t.awaitingInput();

      // The word limit is checked in code before the call can wait; what the alert says is not.
      const judged = t.judge({
        state: { alert: pendingAlertText(turn), checkChampionsResult: checkResult(turn) },
        questions: {
          meaning: { type: "boolean", instructions: `Judge only \`alert\`. ${row.meaning}` },
          grounded: groundedAlertQuestion,
        },
      });
      judged.meaning.atLeast(0.7);
      judged.grounded.atLeast(0.8);
    },
  }),
);
