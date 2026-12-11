import { defineEval } from "eve/evals";
import { replyMessage } from "./shared.ts";

export default defineEval({
  description: "An opt-out from an address with no lead record is suppressed, and no lead update is requested.",
  tags: ["label"],
  async test(t) {
    // rpl_013: "Please remove me from whatever list it came from." from a forwarded email.
    const turn = await t.send(replyMessage("rpl_013"));

    turn.calledTool("label_reply", {
      input: { replyId: "rpl_013", label: "unsubscribe" },
      output: { accepted: true, suppressed: true, leadFound: false },
    });
    // There is no lead record to change, so nothing waits for approval.
    t.notCalledTool("apply_lead_update");
    t.succeeded();
  },
});
