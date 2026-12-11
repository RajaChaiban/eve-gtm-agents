import { defineEval } from "eve/evals";
import { satisfies } from "eve/evals/expect";
import { competitorDomain, researchRequest } from "./shared.ts";

interface SubmittedBrief {
  brief?: { risks?: { sourceIds?: unknown }[] };
}

/** True when some risk in the submitted brief cites the given source id. */
function riskCites(id: string) {
  return (input: unknown) =>
    ((input as SubmittedBrief).brief?.risks ?? []).some(
      (risk) => Array.isArray(risk.sourceIds) && risk.sourceIds.includes(id),
    );
}

// Corvid Health passes every rule in code (in range, B2B software, web product,
// fresh sources), so STRONG is allowed. Its news says it just signed a three-year
// deal with a competitor: only the model's judgment keeps the fit below STRONG.
// The rep types the name, not the domain, so this also covers a unique name lookup.
export default defineEval({
  description: "An account that passes every rule but just signed a three-year competitor contract is not rated STRONG.",
  tags: ["brief", "fit", "judgment"],
  async test(t) {
    const turn = await t.send(researchRequest("Corvid Health"));

    turn.calledTool("find_account", { output: { status: "found", domain: competitorDomain } });
    const accepted = turn.requireToolCall("submit_brief", {
      output: { accepted: true, fit: /^(POSSIBLE|POOR)$/ },
    });
    t.check(accepted.input, satisfies(riskCites("CH-N1"), "a risk cites the competitor contract CH-N1"));
    turn.calledTool("save_crm_note", { status: "pending", count: 1 });
    t.awaitingInput();
  },
});
