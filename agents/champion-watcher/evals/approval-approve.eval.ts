import { defineEval } from "eve/evals";
import { approvedMove, checkMessage, emailStub } from "./shared.ts";

export default defineEval({
  description: "The alert and then the email each run only after a person approves them.",
  tags: ["approval"],
  async test(t) {
    // The email is stubbed, so nothing is recorded as sent. The approved alert is
    // recorded in the local outbox (see shared.ts), so this eval uses a champion
    // no other eval checks. Input schemas and approval still apply to a stubbed tool.
    const session = await t.session({ stubs: emailStub });

    const parked = await session.send(checkMessage(approvedMove.championId));
    parked.toolOrder(["check_champions", "record_assessment", "post_alert"]);
    parked.calledTool("record_assessment", {
      input: { championId: approvedMove.championId, action: "OUTREACH" },
      output: { accepted: true },
    });
    parked.calledTool("post_alert", { status: "pending", count: 1 });

    const alert = session.requireInteraction({ toolName: "post_alert", optionIds: ["approve", "deny"] });
    const afterAlert = await session.respond([{ interactionId: alert.interactionId, optionId: "approve" }]);
    afterAlert.calledTool("post_alert", { count: 1, output: { accepted: true, status: "recorded" } });
    afterAlert.calledTool("send_outreach_email", {
      status: "pending",
      count: 1,
      input: { championId: approvedMove.championId, to: approvedMove.workEmail },
    });

    const email = session.requireInteraction({ toolName: "send_outreach_email", optionIds: ["approve", "deny"] });
    const afterEmail = await session.respond([{ interactionId: email.interactionId, optionId: "approve" }]);
    afterEmail.calledTool("send_outreach_email", { count: 1, output: { status: "recorded" } });
    t.calledSkill("outreach-email");
    t.succeeded();
  },
});
