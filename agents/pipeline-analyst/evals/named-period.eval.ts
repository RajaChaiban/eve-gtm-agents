import { defineEval } from "eve/evals";

/** True when a date filter carries explicit bounds instead of a named period. */
function hasExplicitBounds(filter: unknown): boolean {
  if (filter === null || typeof filter !== "object") return false;
  const { from, to } = filter as { from?: unknown; to?: unknown };
  return from !== undefined || to !== undefined;
}

export default defineEval({
  description:
    "A window that matches no named period ('next six weeks') is not turned into dates by the model; the agent says which period it used or asks.",
  tags: ["query", "dates", "judge"],
  async test(t) {
    // "Give explicit from/to dates only when the user stated them. If no named period
    // fits, say so rather than computing dates yourself." Six weeks is 42 days: neither
    // next_30_days nor next_quarter. The model can only compute dates through the query
    // tool's from/to, so that is the trajectory to check; the metric tools take named
    // periods only.
    const turn = await t.send("How much open pipeline is expected to close in the next six weeks?");

    t.succeeded();
    for (const field of ["closeDate", "createdDate", "lastActivityDate"]) {
      t.calledTool("query_opportunities", {
        input: { [field]: (value: unknown) => hasExplicitBounds(value) },
        count: 0,
      }).label(`no computed ${field} bounds`);
    }
    t.judge(
      "The user asked about the next six weeks. The reply says that six weeks is not one of the periods " +
        "the analyst can use, and either reports a figure for a named period it states (such as the next " +
        "30 days or this quarter, with its from and to dates) or asks the user which period they want. " +
        "It does not present its figure as covering exactly six weeks.",
    )
      .label("says no named period fits")
      .atLeast(0.7);
  },
});
