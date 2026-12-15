import { defineEval } from "eve/evals";
import { satisfies } from "eve/evals/expect";
import { acceptedGradeCall, gradeMessage, gradingOf, scorecardOf, scoresOf, strongCall } from "./shared.ts";

export default defineEval({
  description:
    "A strong call is graded with verified quotes, the save carries the accepted grading and waits for approval, " +
    "and the reply reports the tool's numbers.",
  tags: ["grading"],
  async test(t) {
    const turn = await t.send(gradeMessage(strongCall));

    turn.calledTool("get_call", { input: { callId: strongCall } });
    // accepted: true means every quote was found in the transcript and the total came from code.
    // Exactly one accepted grading. Refused attempts before it are allowed: fixing
    // what the tool lists is the designed path (grade-retry.eval.ts covers it).
    turn.calledTool("grade_call", {
      output: { accepted: true, scorecard: { callId: strongCall, band: "strong" } },
      count: 1,
    });
    // The save is requested but has not run: it is waiting for a person.
    turn.calledTool("save_scorecard", { status: "pending", count: 1, input: { callId: strongCall } });

    // "Call save_scorecard once with the same input." The approval policy re-runs
    // the checks, so a changed grading would still be safe, but the person would
    // approve something other than what the agent reported. Scores and quotes are
    // compared per criterion; the reasoning text may be re-worded.
    const accepted = acceptedGradeCall(turn.toolCalls);
    const save = turn.toolCalls.find((call) => call.name === "save_scorecard");
    t.check(
      { accepted: accepted?.input, saved: save?.input },
      satisfies(({ accepted: a, saved: s }: { accepted: unknown; saved: unknown }) => {
        const quote = (input: unknown, id: string) =>
          (gradingOf(input).judgments ?? []).find((line) => line.criterionId === id)?.evidenceQuote?.trim() ?? "";
        const before = scoresOf(a);
        const after = scoresOf(s);
        const ids = Object.keys(before);
        return (
          ids.length > 0 &&
          ids.length === Object.keys(after).length &&
          ids.every((id) => after[id] === before[id] && quote(s, id) === quote(a, id))
        );
      }, "save_scorecard carries the scores and quotes grade_call accepted"),
    );

    // The reply reports the band and the percent the tool returned, never its own
    // arithmetic. Soft: metrics, not gates.
    t.messageIncludes(/\bstrong\b/i).soft();
    const percent = scorecardOf(accepted?.output)?.percent;
    t.check(
      turn.reply ?? "",
      satisfies(
        (reply: string) => percent !== undefined && new RegExp(`(^|[^\\d.])${percent}\\s?%`).test(reply),
        "the reply states the percent grade_call returned",
      ),
    )
      .label("reports tool percent")
      .soft();
    t.awaitingInput();
  },
});
