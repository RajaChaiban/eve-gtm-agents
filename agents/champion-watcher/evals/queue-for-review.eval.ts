import { defineEval } from "eve/evals";
import { satisfies } from "eve/evals/expect";
import { checkAlertText, checkEmailDraft } from "../agent/lib/draft-rules.ts";
import { fitsMove } from "./shared.ts";

export default defineEval({
  description:
    "Asked to queue, the agent saves the alert and an email draft that pass the draft rules, and requests no approval.",
  tags: ["queue"],
  async test(t) {
    // Stub the queue so the eval writes nothing to the local review file.
    const session = await t.session({
      stubs: [
        {
          id: "queue",
          tool: "queue_for_review",
          outcome: { response: { accepted: true, alreadyQueued: false, status: "queued", hasEmail: true } },
        },
      ],
    });

    const turn = await session.send(
      `Check champion ${fitsMove.championId}. Do not post or send anything: queue the drafts for review.`,
    );

    turn.calledTool("record_assessment", {
      input: { championId: fitsMove.championId, action: "OUTREACH" },
      output: { accepted: true },
    });
    turn.calledTool("queue_for_review", {
      count: 1,
      input: { championId: fitsMove.championId },
      output: { status: "queued" },
    });
    t.notCalledTool("post_alert");
    t.notCalledTool("send_outreach_email");
    t.succeeded();

    // The action is OUTREACH, so the queued item must carry the email draft too. The stub
    // replaced the tool's own text checks, so run the same rules here on what was queued.
    const queued = turn.requireToolCall("queue_for_review", { input: { championId: fitsMove.championId } });
    const alertText = typeof queued.input.alertText === "string" ? queued.input.alertText : "";
    const email: unknown = queued.input.email;
    const draft: { subject?: unknown; body?: unknown } =
      typeof email === "object" && email !== null ? (email as { subject?: unknown; body?: unknown }) : {};
    const { subject, body } = draft;
    t.check(
      typeof subject === "string" && typeof body === "string" ? checkEmailDraft(subject, body) : ["No email draft was queued."],
      satisfies((problems: string[]) => problems.length === 0, "an email draft was queued and is within the email rules"),
    );
    t.check(
      checkAlertText(alertText),
      satisfies((problems: string[]) => problems.length === 0, "the queued alert is within the alert rules"),
    );
  },
});
