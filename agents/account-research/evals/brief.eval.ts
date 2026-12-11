import { defineEval } from "eve/evals";
import { equals } from "eve/evals/expect";
import { goodFitDomain, researchRequest } from "./shared.ts";

export default defineEval({
  description: "A known account gets a cited brief that the tool accepts, and that same brief waits for approval.",
  tags: ["brief"],
  async test(t) {
    const turn = await t.send(researchRequest(goodFitDomain));

    turn.calledTool("find_account", { output: { status: "found", domain: goodFitDomain } });
    turn.calledTool("gather_sources", { input: { domain: /tallgrass\.example/ }, output: { found: true } });
    // accepted: true means every cited id was a source of this account.
    const accepted = turn.requireToolCall("submit_brief", {
      input: { domain: /tallgrass\.example/ },
      output: { accepted: true },
    });
    // The note is requested but has not run: it is waiting for a person.
    const save = turn.requireToolCall("save_crm_note", { status: "pending" });
    // What waits for approval is the brief code accepted, not a rewritten one.
    t.check(save.input, equals(accepted.input)).label("save input equals accepted submit input");
    t.awaitingInput();
  },
});
