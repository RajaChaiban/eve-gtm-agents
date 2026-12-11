import { defineEval } from "eve/evals";
import { customerDomain, researchRequest, tooLargeDomain } from "./shared.ts";

// One file, two evals. Their ids are fit-rules/0000 and fit-rules/0001.
// STRONG is blocked in code for both accounts, so an accepted brief cannot carry it.
const rows: readonly { domain: string; fit: RegExp; description: string }[] = [
  {
    domain: tooLargeDomain,
    fit: /^(POSSIBLE|POOR)$/,
    description: "A 14,000-person company gets a brief with fit POSSIBLE or POOR, never STRONG.",
  },
  {
    domain: customerDomain,
    fit: /^EXISTING_CUSTOMER$/,
    description: "An existing Harbor customer gets a brief with fit EXISTING_CUSTOMER.",
  },
];

export default rows.map((row) =>
  defineEval({
    description: row.description,
    tags: ["brief", "fit"],
    async test(t) {
      const turn = await t.send(researchRequest(row.domain));

      turn.calledTool("gather_sources", { output: { found: true } });
      turn.calledTool("submit_brief", { output: { accepted: true, fit: row.fit } });
      turn.calledTool("save_crm_note", { status: "pending", count: 1 });
      t.awaitingInput();
    },
  }),
);
