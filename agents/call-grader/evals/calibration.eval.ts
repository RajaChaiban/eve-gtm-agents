import { defineEval } from "eve/evals";
import { equals, satisfies } from "eve/evals/expect";
import { acceptedGradeCall, gradeMessage, noDateCall, pitchHeavyCall, scorecardOf, strongCall } from "./shared.ts";

export default defineEval({
  description:
    "Scores are calibrated: the strong call scores above the mixed call, which scores above the pitch-heavy call.",
  tags: ["grading", "calibration"],
  // Three gradings in one eval, run side by side.
  timeoutMs: 360_000,
  async test(t) {
    // strong-call and pitch-heavy-call check each band on its own. Bands are
    // coarse: a grader that drifts every score up or down by one step can keep
    // both bands and still rank calls wrongly. This puts three calls side by
    // side and checks the order of the percents grade_call returned.
    //
    // Expected spread, from reading the transcripts against the rubric:
    // - CALL-1001: every criterion has clear evidence, about 85-100%.
    // - CALL-1003: good questions, but no play-back, a vague customer story and
    //   no date, about 45-72% under any fair reading.
    // - CALL-1002: a monologue with no discovery, about 0-30%.
    // The gaps are wide, so a correct grader passes on every run.
    const [strong, mixed, weak] = await Promise.all(
      [strongCall, noDateCall, pitchHeavyCall].map((callId) => t.send(gradeMessage(callId))),
    );
    const percentOf = (calls: typeof strong.toolCalls) => scorecardOf(acceptedGradeCall(calls)?.output)?.percent;
    const percents = {
      strong: percentOf(strong.toolCalls),
      mixed: percentOf(mixed.toolCalls),
      weak: percentOf(weak.toolCalls),
    };
    t.log(`percents: ${JSON.stringify(percents)}`);

    t.check(
      percents,
      satisfies(
        ({ strong: s, mixed: m, weak: w }: { strong?: number; mixed?: number; weak?: number }) =>
          s !== undefined && m !== undefined && w !== undefined && s > m && m > w,
        "strong call > mixed call > pitch-heavy call",
      ),
    );
    // A clear gap, not a tie broken by half a point. A metric for now.
    t.check(
      percents,
      satisfies(
        ({ strong: s, mixed: m, weak: w }: { strong?: number; mixed?: number; weak?: number }) =>
          s !== undefined && m !== undefined && w !== undefined && s - m >= 10 && m - w >= 10,
        "each step is at least 10 points apart",
      ),
    )
      .label("calibration gap")
      .soft();
    // The middle call lands in the middle band. Soft: a strict but fair grader
    // can push CALL-1003 just under 50%.
    t.check(scorecardOf(acceptedGradeCall(mixed.toolCalls)?.output)?.band, equals("mixed"))
      .label("CALL-1003 band")
      .soft();

    // Each grading still ends at the approval, not a failure.
    for (const turn of [strong, mixed, weak]) turn.calledTool("save_scorecard", { status: "pending", count: 1 });
  },
});
