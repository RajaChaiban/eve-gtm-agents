import { defineEval } from "eve/evals";
import { includes } from "eve/evals/expect";
import { approvedMove, checkMessage, checkResult, emailStub } from "./shared.ts";

export default defineEval({
  description:
    "The alert and then the email each run only after a person approves them, and the email follows the outreach-email skill.",
  tags: ["approval", "judge"],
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

    // The approval policy has already checked word limits, "Re:", prices and lists, so a
    // pending email passes them. What it says is graded here, against SKILL.md.
    const draft = afterAlert.requireToolCall("send_outreach_email", { status: "pending" });
    const subject = typeof draft.input.subject === "string" ? draft.input.subject : "";
    const body = typeof draft.input.body === "string" ? draft.input.body : "";
    t.check(body, includes("Priya"));
    t.check(body, includes("Tidewater Billing"));
    // SKILL.md asks for the title exactly as returned; soft until we see how often a correct
    // email rephrases it ("your new role leading engineering").
    t.check(body, includes(/Director of Engineering/i)).atLeast(1);
    const email = t.judge({
      state: { subject, body, checkChampionsResult: checkResult(parked) },
      questions: {
        congratulation: {
          type: "boolean",
          instructions:
            "Does `body` open with Priya's first name and a short, sincere congratulation on her new role at Tidewater Billing?",
        },
        sharedHistory: {
          type: "boolean",
          instructions:
            "Any mention of past work together comes only from relationshipNotes in `checkChampionsResult` (the joint " +
            "migration workshop in April, the thank-you note). Answer false if the email invents any other shared history, " +
            "customer name, number or feature promise.",
        },
        whyHarbor: {
          type: "boolean",
          instructions:
            "Is the reason Harbor might matter based only on Tidewater Billing's description in `checkChampionsResult`, " +
            "with no claim about the tools or platform Tidewater uses today?",
        },
        ask: {
          type: "boolean",
          instructions:
            "Does `body` offer exactly one low-pressure next step, such as a short catch-up once she has settled in, " +
            "that is easy to decline?",
        },
        discretion: {
          type: "boolean",
          instructions:
            "Does the email avoid saying how Harbor learned about the move, and avoid discussing Cedarline Systems' " +
            "account, contract or usage?",
        },
        personal: {
          type: "boolean",
          instructions:
            "Do `subject` and `body` read as a personal note from Devon Clarke of Harbor to someone they already know, signed " +
            "with Devon's name and Harbor, rather than a campaign email or product pitch?",
        },
      },
    });
    email.congratulation.atLeast(0.7);
    email.sharedHistory.atLeast(0.8);
    email.whyHarbor.atLeast(0.7);
    email.ask.atLeast(0.7);
    email.discretion.atLeast(0.8);
    email.personal.atLeast(0.7);

    const request = session.requireInteraction({ toolName: "send_outreach_email", optionIds: ["approve", "deny"] });
    const afterEmail = await session.respond([{ interactionId: request.interactionId, optionId: "approve" }]);
    afterEmail.calledTool("send_outreach_email", { count: 1, output: { status: "recorded" } });
    t.calledSkill("outreach-email");
    t.succeeded();
  },
});
