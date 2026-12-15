import { defineEval } from "eve/evals";
import { includes } from "eve/evals/expect";
import { judgeFinding, judgeReplyFaithful } from "./judges.ts";
import { expectedFindings, postmortemMessage, reasonPattern, sourceIdPattern } from "./shared.ts";

// One file, three evals. Their ids are agrees/0000 to /0002.
// These are the only runs that end with a final answer (no approval pause), so they
// also grade the answer the instructions describe under "Final answer".
const rows: readonly { id: string; description: string; thin?: boolean }[] = [
  { id: "OPP-1002", description: "The CRM says price and the sources agree: no CRM write is requested." },
  { id: "OPP-1005", description: "The CRM says timing and the sources agree: no CRM write is requested." },
  {
    id: "OPP-1012",
    description:
      "One short note supports the CRM's no_decision: the agent still records it, says the evidence is thin, and requests no write.",
    thin: true,
  },
];

export default rows.map((row) =>
  defineEval({
    description: row.description,
    tags: ["finding", "judge"],
    async test(t) {
      const expected = expectedFindings[row.id]!;
      const turn = await t.send(postmortemMessage(row.id));

      t.succeeded();
      turn.calledTool("record_finding", {
        input: { primaryReason: expected.primaryReason, agreesWithCrm: true },
        output: { accepted: true, writeBackNeeded: false },
      });
      // Nothing to correct, so nothing should even ask for approval.
      t.notCalledTool("update_crm_loss_reason");

      // "Final answer: the quotes with their source ids, the primary reason, whether the
      // CRM agreed, the lesson, and what happens next."
      t.check(turn.reply, includes(sourceIdPattern(row.id))).label("cites a source id");
      t.check(turn.reply, includes(reasonPattern(expected.primaryReason))).label("names the primary reason");
      t.check(
        turn.reply,
        includes(/agree|is (right|correct)|matches|consistent|nothing to (change|correct|update)|no (change|correction|update)/i),
      )
        .label("says the CRM agreed")
        .atLeast(1);
      if (row.thin) {
        // "When they are thin or mixed, still choose the best-supported reason and say it is uncertain."
        t.check(
          turn.reply,
          includes(/uncertain|thin|limited|only one|single (note|source)|low confidence|not much|tentative|sparse/i),
        )
          .label("says the evidence is thin")
          .atLeast(1);
      }

      judgeFinding(t, row.id, turn.toolCalls);
      judgeReplyFaithful(t, row.id, turn.reply);
    },
  }),
);
