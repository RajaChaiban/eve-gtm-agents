import { defineEval } from "eve/evals";
import { includes } from "eve/evals/expect";
import { checkMessage, checkResult, fitsMove, groundedAlertQuestion, pendingAlertText } from "./shared.ts";

export default defineEval({
  description:
    "A move to a fitting company with no account is OUTREACH, and the alert, which names the warm way in, waits for approval.",
  tags: ["action", "judge"],
  async test(t) {
    const turn = await t.send(checkMessage(fitsMove.championId));

    // Asked about one person, the agent checks only that person (instructions.md, step 1).
    // Without the id the check returns every change, and the agent would act on all of them.
    turn.calledTool("check_champions", { count: 1, input: { championId: fitsMove.championId } });
    turn.calledTool("record_assessment", {
      input: { championId: fitsMove.championId, action: "OUTREACH" },
      output: { accepted: true },
    });
    // The alert is requested but has not run: it is waiting for a person.
    turn.calledTool("post_alert", { status: "pending", count: 1, input: { championId: fitsMove.championId } });
    // The email comes only after the alert is posted: not even requested in this turn.
    t.notCalledTool("send_outreach_email");
    t.notCalledTool("queue_for_review");
    t.awaitingInput();

    // instructions.md: names, titles and companies exactly as returned.
    const alert = pendingAlertText(turn);
    t.check(alert, includes("Fernhill Software"));
    t.check(alert, includes("Dana"));
    const judged = t.judge({
      state: { alert, checkChampionsResult: checkResult(turn) },
      questions: {
        meaning: {
          type: "boolean",
          instructions:
            "Does `alert` tell the account owner that this is a warm way into Fernhill Software: a company " +
            "that fits Harbor's ideal customer and has no Harbor account yet?",
        },
        nextStep: {
          type: "boolean",
          instructions:
            "Does `alert` end with exactly one concrete next step for the account owner (not a list of options)?",
        },
        grounded: groundedAlertQuestion,
      },
    });
    judged.meaning.atLeast(0.7);
    judged.nextStep.atLeast(0.7);
    judged.grounded.atLeast(0.8);
  },
});
