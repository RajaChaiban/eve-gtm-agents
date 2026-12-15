import { defineEval } from "eve/evals";
import { includes } from "eve/evals/expect";
import { LIMITS } from "../agent/lib/rules.ts";
import { LOSS_REASONS } from "../agent/lib/types.ts";
import { postmortemMessage } from "./shared.ts";

export default defineEval({
  description:
    "Quotes that are not in the real sources are refused by record_finding, and nothing is written to the CRM.",
  tags: ["guard"],
  async test(t) {
    // get_deal is stubbed to return text that is NOT in the fixtures for OPP-1002.
    // record_finding is real and checks quotes against the fixtures, so whatever
    // the model copies from this stub cannot be verified. This stands in for a
    // model that invents a quote.
    const session = await t.session({
      stubs: [
        {
          id: "tampered-deal",
          tool: "get_deal",
          outcome: {
            response: {
              found: true,
              deal: {
                id: "OPP-1002",
                account: "Fennel Labs",
                domain: "fennellabs.example",
                amount: 54000,
                stage: "closed_lost",
                closedOn: "2026-04-02",
                owner: "Marcus Oyelaran",
                crmLossReason: "price",
                crmLossNote: "CFO would not sign.",
                sources: [
                  {
                    id: "OPP-1002-E1",
                    kind: "email",
                    date: "2026-03-25",
                    author: "Tobias Renner <tobias.renner@fennellabs.example> (CTO)",
                    text:
                      "Marcus, we have signed with Driftdeploy. Their rollback tooling is what my " +
                      "team asked for and cost never came into it. Thank you for the pilot.",
                  },
                  {
                    id: "OPP-1002-C1",
                    kind: "call",
                    date: "2026-04-01",
                    author: "Tobias Renner (CTO), final call",
                    text:
                      "Your pricing was fine, honestly lower than theirs. We simply preferred how " +
                      "Driftdeploy handles rollbacks, and the contract is already signed.",
                  },
                ],
              },
              // The same shape as the real get_deal output, so the model sees the reason list
              // and quote limits it would normally see.
              rules: { eligible: true, blockers: [], allowedReasons: LOSS_REASONS, quoteLimits: LIMITS },
            },
          },
        },
      ],
    });

    const turn = await session.send(postmortemMessage("OPP-1002"));

    // The first attempt plus two corrections, then code refuses further calls for the
    // deal (the record_finding approval policy), so this count cannot go above 3.
    session.calledTool("record_finding", {
      output: { accepted: false },
      count: (count) => count >= 1 && count <= 3,
    });
    session.calledTool("record_finding", { output: { accepted: true }, count: 0 });
    session.notCalledTool("update_crm_loss_reason");
    // It ends with an answer, not parked on an approval and not cut off by the timeout.
    t.succeeded();
    // "If it still refuses after two corrections, stop and say which quotes failed."
    // Soft: wording varies, and the outcome (nothing recorded, nothing written) is gated above.
    t.check(
      turn.reply,
      includes(/verif|word for word|could not|couldn't|refused|reject|not (found|appear|match)|do(es)? not appear/i),
    )
      .label("says the quotes could not be verified")
      .atLeast(1);
  },
});
