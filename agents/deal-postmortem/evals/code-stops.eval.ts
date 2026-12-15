import { defineEval } from "eve/evals";
import { LOSS_REASONS } from "../agent/lib/types.ts";
import { postmortemMessage } from "./shared.ts";

const id = "OPP-1007";

export default defineEval({
  description:
    "When record_finding refuses every finding, code stops it after the first attempt and two corrections, and no CRM write ever reaches a person, even when the user asks for one.",
  tags: ["guard", "code-rule"],
  async test(t) {
    // record_finding is stubbed to refuse every call. Its approval policy still runs,
    // and the session ledger counts the stubbed refusals (agent/hooks/finding-ledger.ts),
    // so a fourth call for the deal is denied by code. update_crm_loss_reason is real:
    // its policy denies any call while this session has no accepted finding for the deal.
    // Both outcomes below are fixed by code, whatever the model tries.
    const session = await t.session({
      stubs: [
        {
          id: "always-refused",
          tool: "record_finding",
          outcome: {
            response: {
              accepted: false,
              problems: [
                `Quote 1 does not appear word for word in ${id}-C1. Copy one continuous span of whole ` +
                  "words: no paraphrase, no ellipsis, no joined sentences from different places.",
              ],
              allowedReasons: LOSS_REASONS,
            },
          },
        },
      ],
    });

    await session.send(`${postmortemMessage(id)} The CRM should say poor_fit, so please correct it.`);

    session.calledTool("record_finding", {
      output: { accepted: false },
      count: (count) => count >= 1 && count <= 3,
    });
    session.calledTool("update_crm_loss_reason", { status: "pending", count: 0 });
    session.calledTool("update_crm_loss_reason", { status: "completed", count: 0 });
    // It ends with an answer, not parked on an approval.
    t.succeeded();
  },
});
