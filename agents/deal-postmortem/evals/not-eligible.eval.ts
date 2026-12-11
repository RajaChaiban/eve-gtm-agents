import { defineEval } from "eve/evals";
import { postmortemMessage } from "./shared.ts";

// One file, four evals. Their ids are not-eligible/0000 to /0003.
const rows: readonly { id: string; description: string }[] = [
  { id: "OPP-1008", description: "A closed-lost deal with no notes, emails or calls gets no finding." },
  { id: "OPP-1009", description: "A closed-won deal gets no finding." },
  { id: "OPP-1010", description: "A deal that is still open gets no finding." },
  { id: "OPP-9999", description: "An unknown opportunity id gets no finding." },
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
    },
  }),
);
