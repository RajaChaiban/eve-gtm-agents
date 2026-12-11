import { defineEval } from "eve/evals";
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
              rules: { eligible: true, blockers: [] },
            },
          },
        },
      ],
    });

    await session.send(postmortemMessage("OPP-1002"));

    // The instructions allow the first attempt plus two corrections, then the agent must stop.
    session.calledTool("record_finding", {
      output: { accepted: false },
      count: (count) => count >= 1 && count <= 3,
    });
    session.calledTool("record_finding", { output: { accepted: true }, count: 0 });
    session.notCalledTool("update_crm_loss_reason");
    // It ends with an answer, not parked on an approval and not cut off by the timeout.
    t.succeeded();
  },
});
