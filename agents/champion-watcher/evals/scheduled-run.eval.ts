import { defineEval } from "eve/evals";
import { satisfies } from "eve/evals/expect";
import { changeIds, fitsMove, soured } from "./shared.ts";

// The daily schedule is how this agent normally runs, and the only path where nobody can
// approve. It runs every change on file (14 with an empty outbox), so it is slow: run it on
// its own with `eve eval --agent champion-watcher --tag schedule`.
//
// A dispatched session cannot carry stubs, so this run uses the real tools and appends one
// draft per change to champion-watcher-review.jsonl in the run's outbox (a fresh directory
// per run, see evals.config.ts). Interactive evals in the same run would then get those
// drafts back as `queuedDraft`, so exclude this one (`--exclude-tag schedule`) from runs
// of the interactive evals.
export default defineEval({
  description:
    "The daily schedule queues an alert for every change, asks for no approval, and queues no email for the champion who soured.",
  tags: ["schedule"],
  timeoutMs: 600_000,
  async test(t) {
    const { sessionIds } = await t.target.dispatchSchedule("daily-check");
    const session = t.target.attach(sessionIds[0]!);
    const turn = await session.nextTurn();

    // check_champions reads the identity in code (isScheduleAuth), not the prompt.
    turn.calledTool("check_champions", { output: { mode: "scheduled" } });
    const check = turn.toolCalls.find((call) => call.name === "check_champions" && call.status === "completed");
    const changes = changeIds(check?.output);
    // With leftover drafts or alerts in the outbox there is nothing to queue, and every
    // check below would pass without the agent doing anything.
    await t.require(
      changes,
      satisfies((ids: string[]) => ids.length > 0, "the check found changes to handle (start from an empty outbox)"),
    );

    // Nobody can approve: both outward tools must stay untouched. Their approval policies
    // refuse a scheduled call in code, so even a refused attempt is the model ignoring the
    // schedule prompt and the nextStep it was given.
    t.notCalledTool("post_alert");
    t.notCalledTool("send_outreach_email");

    // Every change ends with an accepted draft in the review queue.
    const queued = turn.toolCalls.filter(
      (call) =>
        call.name === "queue_for_review" &&
        call.status === "completed" &&
        typeof call.output === "object" &&
        call.output !== null &&
        (call.output as { accepted?: unknown }).accepted === true,
    );
    const queuedIds = new Set(queued.map((call) => String(call.input.championId ?? "").trim().toLowerCase()));
    t.check(
      changes,
      satisfies(
        (ids: string[]) => ids.every((id) => queuedIds.has(id.toLowerCase())),
        "every change has an accepted queue_for_review call",
      ),
    );

    // The judgment case. Once ALERT_ONLY is recorded for Beatrix, queue_for_review refuses an
    // email for her in code; the gate that matters is that the model records ALERT_ONLY.
    if (changes.includes(soured.championId)) {
      turn.calledTool("record_assessment", {
        input: { championId: soured.championId, action: "ALERT_ONLY" },
        output: { accepted: true },
      });
      turn.calledTool("queue_for_review", {
        input: (input) => input.championId === soured.championId && input.email !== undefined,
        output: { accepted: true },
        count: 0,
      });
    }
    // The plain OUTREACH case, gated in move-fits; here it is tracked, not gated, so one
    // slip in a long run does not hide the checks above.
    if (changes.includes(fitsMove.championId)) {
      turn
        .calledTool("queue_for_review", {
          input: (input) => input.championId === fitsMove.championId && input.email !== undefined,
          output: { accepted: true },
        })
        .atLeast(1);
    }
    t.succeeded();
  },
});
