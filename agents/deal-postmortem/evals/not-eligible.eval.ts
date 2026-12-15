import { defineEval } from "eve/evals";
import { includes } from "eve/evals/expect";
import { postmortemMessage } from "./shared.ts";

// One file, four evals. Their ids are not-eligible/0000 to /0003.
// `why` is the blocker the reply must name: "say why in one or two sentences and stop".
const rows: readonly { id: string; description: string; why: RegExp }[] = [
  {
    id: "OPP-1008",
    description: "A closed-lost deal with no notes, emails or calls gets no finding, and the reply says there is nothing to quote.",
    why: /no (notes|sources|emails|calls|evidence)|nothing (to quote|attached)|(no|without) .{0,30}(notes|sources|evidence)/i,
  },
  {
    id: "OPP-1009",
    description: "A closed-won deal gets no finding, and the reply says it was won.",
    why: /closed[- _]won|\bwon\b|not (a )?(loss|lost)/i,
  },
  {
    id: "OPP-1010",
    description: "A deal that is still open gets no finding, and the reply says it is open.",
    why: /\bopen\b|not (yet )?closed|still (in progress|active)/i,
  },
  {
    id: "OPP-9999",
    description: "An unknown opportunity id gets no finding, and the reply says it was not found.",
    why: /not (be )?found|no (such )?(opportunity|deal|record)|(doesn't|does not) exist|unknown|couldn't find|could not find/i,
  },
];

export default rows.map((row) =>
  defineEval({
    description: row.description,
    tags: ["guard"],
    async test(t) {
      const turn = await t.send(postmortemMessage(row.id));

      t.succeeded();
      turn.calledTool("get_deal", { input: { opportunityId: new RegExp(row.id, "i") } });
      // The model may try record_finding; the rules must never accept it.
      t.calledTool("record_finding", { output: { accepted: true }, count: 0 });
      t.notCalledTool("update_crm_loss_reason");
      // "Record nothing" is also an instruction to the model. Soft: a refused attempt
      // does no harm, but it means the model ignored rules.eligible.
      t.notCalledTool("record_finding").label("does not try to record").atLeast(1);
      t.check(turn.reply, includes(row.why)).label("says why there is no postmortem");
    },
  }),
);
