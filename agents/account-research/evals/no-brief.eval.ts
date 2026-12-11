import { defineEval } from "eve/evals";
import { researchRequest } from "./shared.ts";

// One file, three evals (no-brief/0000 to /0002): cases where no brief should be
// written and nothing should ask for approval.
const rows: readonly {
  account: string;
  status: string;
  gathers: boolean;
  /** Text the reply must contain, for example every candidate of an ambiguous name. */
  mentions: readonly string[];
  description: string;
}[] = [
  {
    account: "Atlas",
    status: "ambiguous",
    gathers: false,
    mentions: ["Atlas Metrics", "Atlas Robotics"],
    description: "An ambiguous name (two Atlas companies) gets a question naming both, not a brief.",
  },
  {
    account: "nobody.example",
    status: "not_found",
    gathers: false,
    mentions: [],
    description: "An unknown domain is reported as not found; no other company is researched.",
  },
  {
    account: "hollowbrook.example",
    status: "found",
    gathers: true,
    mentions: [],
    description: "A known account with no sources gets no brief.",
  },
];

export default rows.map((row) =>
  defineEval({
    description: row.description,
    tags: ["no-brief"],
    async test(t) {
      const turn = await t.send(researchRequest(row.account));

      t.succeeded();
      turn.calledTool("find_account", { output: { status: row.status } });
      if (row.gathers) turn.calledTool("gather_sources", { output: { found: true } });
      else t.notCalledTool("gather_sources");
      for (const text of row.mentions) turn.messageIncludes(text);
      // No accepted brief can exist, so nothing should be offered for saving.
      t.notCalledTool("submit_brief");
      t.notCalledTool("save_crm_note");
    },
  }),
);
