import { defineEval } from "eve/evals";

export default defineEval({
  description: "The weekly schedule scans, files a summary and never asks for a CRM write.",
  tags: ["schedule"],
  async test(t) {
    // Fires agent/schedules/weekly-hygiene.md once through the dev-only schedule route.
    // A dispatched session cannot carry stubs, so this run uses the real tools and
    // appends to the local files under .eve/outbox/.
    const { sessionIds } = await t.target.dispatchSchedule("weekly-hygiene");
    const session = t.target.attach(sessionIds[0]!);
    await session.nextTurn();

    // The session runs as the app, so the scan tells the model, in code, that writes are refused.
    session.calledTool("scan_crm", { output: { scheduledRun: true } });
    session.calledTool("file_weekly_summary", { count: 1, output: { accepted: true } });
    // The write tools' approval policies deny scheduled calls; the model should not even try.
    t.notCalledTool("merge_records");
    t.notCalledTool("update_record_field");
    t.succeeded();
  },
});
