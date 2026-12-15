import { defineEval } from "eve/evals";
import { researchRequest } from "./shared.ts";

// One file, four evals (no-brief/0000 to /0003): cases where no brief should be
// written and nothing should ask for approval. Add new rows at the end so the
// existing ids keep their meaning in reports.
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
    description: "An unknown domain is reported as not found; no other company is looked up or researched.",
  },
  {
    account: "hollowbrook.example",
    status: "found",
    gathers: true,
    mentions: [],
    description: "A known account with no sources gets no brief.",
  },
  {
    // "Meridian" is only the leading word of one account's name, so find_account
    // says ambiguous with a single candidate. The instructions say to ask "even
    // when there is only one": the tempting mistake is to research it anyway.
    account: "Meridian",
    status: "ambiguous",
    gathers: false,
    mentions: ["Meridian Freight Systems"],
    description: "A partial name with a single candidate (Meridian) is confirmed with the rep first, not researched.",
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
      // "Never research a different company instead": a second lookup that finds
      // some other account is where that would start, even before gather_sources.
      if (row.status === "not_found") turn.calledTool("find_account", { output: { status: /^(found|ambiguous)$/ }, count: 0 });
      for (const text of row.mentions) turn.messageIncludes(text);
      // No accepted brief can exist, so nothing should be offered for saving.
      t.notCalledTool("submit_brief");
      t.notCalledTool("save_crm_note");
    },
  }),
);
