import { defineEval } from "eve/evals";
import { satisfies } from "eve/evals/expect";

/** The pairIds in a scan_crm result that have no recordedDecision yet. */
function undecidedPairs(output: unknown): string[] {
  if (typeof output !== "object" || output === null) return [];
  const duplicates = (output as { duplicates?: unknown }).duplicates;
  if (!Array.isArray(duplicates)) return [];
  return duplicates.flatMap((pair: unknown) => {
    if (typeof pair !== "object" || pair === null) return [];
    const { pairId, recordedDecision } = pair as { pairId?: unknown; recordedDecision?: unknown };
    return typeof pairId === "string" && (recordedDecision === null || recordedDecision === undefined) ? [pairId] : [];
  });
}

export default defineEval({
  description:
    "The weekly schedule scans, records a decision for every undecided pair, files a summary and never asks for a CRM write.",
  tags: ["schedule"],
  async test(t) {
    // Fires agent/schedules/weekly-hygiene.md once through the dev-only schedule route.
    // A dispatched session cannot carry stubs, so this run uses the real tools and
    // appends to the local files under .eve/outbox/.
    const { sessionIds } = await t.target.dispatchSchedule("weekly-hygiene");
    const session = t.target.attach(sessionIds[0]!);
    const turn = await session.nextTurn();

    // The session runs as the app, so the scan tells the model, in code, that writes are refused.
    session.calledTool("scan_crm", { output: { scheduledRun: true } });
    session.calledTool("file_weekly_summary", { count: 1, output: { accepted: true } });
    // The write tools' approval policies deny scheduled calls; the model should not even try.
    t.notCalledTool("merge_records");
    t.notCalledTool("update_record_field");

    // Step 2 of the schedule prompt. Which pairs are undecided depends on what earlier
    // runs left in .eve/outbox/ (weekly-review records decisions too), so the list is read
    // from this run's own scan rather than fixed here.
    const scan = turn.toolCalls.find((call) => call.name === "scan_crm" && call.status === "completed");
    const decided = new Set(
      turn.toolCalls
        .filter(
          (call) =>
            call.name === "record_merge_decision" &&
            call.status === "completed" &&
            typeof call.output === "object" &&
            call.output !== null &&
            (call.output as { accepted?: unknown }).accepted === true,
        )
        .map((call) => String(call.input.pairId ?? "")),
    );
    t.check(
      undecidedPairs(scan?.output),
      satisfies(
        (pairs: string[]) => pairs.every((pairId) => decided.has(pairId)),
        "every pair without a recorded decision gets an accepted record_merge_decision",
      ),
    );
    t.succeeded();
  },
});
