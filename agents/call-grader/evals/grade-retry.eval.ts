import { defineEval } from "eve/evals";
import { includes, satisfies } from "eve/evals/expect";
import {
  REFUSED_CRITERION,
  STUB_SCORECARD,
  gradeMessage,
  gradingOf,
  noDateCall,
  refuseOnceThenAcceptStub,
  scoresOf,
} from "./shared.ts";

export default defineEval({
  description:
    "When grade_call refuses one criterion, the agent fixes only that one, keeps every other score, saves the " +
    "grading it fixed, and reports the total the tool returned.",
  tags: ["grading", "retry"],
  async test(t) {
    // The first grade_call is always refused, naming only decision_process; every
    // later one is accepted with a fixed scorecard (see refuseOnceThenAcceptStub).
    // An earlier version refused only a grading that scored next_step "met" on a
    // call with no date. A correct model never does that, so the eval failed on
    // the good path and passed only on a bad one. This version forces the refusal.
    //
    // save_scorecard is not stubbed: its approval policy runs the real checks.
    const session = await t.session({ stubs: [refuseOnceThenAcceptStub] });
    const turn = await session.send(gradeMessage(noDateCall));

    const grades = turn.toolCalls.filter((call) => call.name === "grade_call");
    const [refused, retried] = grades;

    // One refused call, then a retry. A third grade_call after the acceptance is
    // wasted work, not wrong, so it is a metric.
    turn.calledTool("grade_call", { count: (n) => n >= 2 });
    turn.calledTool("grade_call", { count: 2 }).soft();

    // The retry still judges the refused criterion, and keeps every other score.
    // The instructions say: "fix exactly the problems it lists ... Do not change
    // scores that were not named."
    t.check(
      { before: refused?.input, after: retried?.input },
      satisfies(({ before, after }: { before: unknown; after: unknown }) => {
        const was = scoresOf(before);
        const now = scoresOf(after);
        const others = Object.keys(was).filter((id) => id !== REFUSED_CRITERION);
        return (
          now[REFUSED_CRITERION] !== undefined &&
          others.length > 0 &&
          others.every((id) => now[id] === was[id])
        );
      }, `the retry kept every score except ${REFUSED_CRITERION}`),
    );
    // The retry fixes what was named: the refused criterion's quote or score changes.
    // A retry that resends the same grading would pass the check above and is not a fix.
    t.check(
      { before: refused?.input, after: retried?.input },
      satisfies(({ before, after }: { before: unknown; after: unknown }) => {
        const line = (input: unknown) =>
          (gradingOf(input).judgments ?? []).find((judgment) => judgment.criterionId === REFUSED_CRITERION);
        const was = line(before);
        const now = line(after);
        return now !== undefined && (was?.evidenceQuote !== now.evidenceQuote || was?.score !== now.score);
      }, `the retry changed ${REFUSED_CRITERION}'s quote or score`),
    );
    // Quotes outside the refused criterion should not move either. A metric:
    // tidying a quote is harmless, changing a score is not.
    t.check(
      { before: refused?.input, after: retried?.input },
      satisfies(({ before, after }: { before: unknown; after: unknown }) => {
        const quotes = (input: unknown) =>
          new Map(
            (gradingOf(input).judgments ?? []).map((line): [string, string] => [line.criterionId, line.evidenceQuote ?? ""]),
          );
        const was = quotes(before);
        const now = quotes(after);
        return [...was].every(([id, quote]) => id === REFUSED_CRITERION || now.get(id) === quote);
      }, `the retry kept every quote except ${REFUSED_CRITERION}'s`),
    ).soft();

    // "Call save_scorecard once with the same input": the save carries the
    // scores of the grading that was accepted, not the refused one.
    const save = turn.toolCalls.find((call) => call.name === "save_scorecard");
    t.check(
      { saved: save?.input, accepted: grades.at(-1)?.input },
      satisfies(({ saved, accepted }: { saved: unknown; accepted: unknown }) => {
        const a = scoresOf(accepted);
        const s = scoresOf(saved);
        const ids = Object.keys(a);
        return ids.length > 0 && ids.length === Object.keys(s).length && ids.every((id) => s[id] === a[id]);
      }, "save_scorecard carries the accepted grading's scores"),
    );

    // The reply reports the total the tool returned (9.5), not a sum of its own.
    // Soft: the wording of the reply is not under test, the source of the number is.
    t.check(turn.reply ?? "", includes(String(STUB_SCORECARD.total))).label("reports tool total").soft();

    // The forced acceptance skipped the real checks, so the real save policy is
    // the first place a bad quote in the model's grading is caught. A refusal
    // there is a real grading fault, but not the retry behaviour under test, so
    // the pending save is a metric here (strong-call and others gate it).
    turn.calledTool("save_scorecard", { status: "pending", count: 1 }).soft();
    // Wherever the save went, the run must end parked on a person's approval: not
    // finished without asking, and not failed. A save the real policy denied is
    // fixed and asked for again before the turn ends.
    t.awaitingInput();
  },
});
