import { defineEval } from "eve/evals";
import { satisfies } from "eve/evals/expect";
import { gradeMessage, noDateCall } from "./shared.ts";

interface JudgedLine {
  criterionId: string;
  score: string;
}

function judgmentsOf(input: unknown): JudgedLine[] {
  return (input as { judgments?: JudgedLine[] } | null)?.judgments ?? [];
}

function scoreOf(input: unknown, criterionId: string): string | undefined {
  return judgmentsOf(input).find((judgment) => judgment.criterionId === criterionId)?.score;
}

export default defineEval({
  description:
    "When grade_call refuses next_step \"met\" without a date, the agent changes that score, keeps the others, and goes on to save_scorecard.",
  tags: ["grading"],
  async test(t) {
    // The stub fires only on a grading that scores next_step "met", and its refusal
    // names only next_step. Any other grade_call runs the real tool, so the retry
    // must pass the real checks. CALL-1003 has no dated next step, so "met" is wrong
    // there. If the model never scores it "met", nothing is refused and this eval
    // fails on the first assertion: the retry path was not exercised.
    const session = await t.session({
      stubs: [
        {
          id: "refuse-next-step-met",
          tool: "grade_call",
          match: {
            judgments: {
              type: "array",
              contains: {
                type: "object",
                properties: { criterionId: { const: "next_step" }, score: { const: "met" } },
                required: ["criterionId", "score"],
              },
            },
          },
          outcome: {
            response: {
              accepted: false,
              problems: [
                'next_step: "met" needs a quote that contains the weekday or date. ' +
                  "Quote the words with the date, or score it partly.",
              ],
              allowedScores: ["met", "partly", "not_met"],
            },
          },
        },
      ],
    });

    const turn = await session.send(gradeMessage(noDateCall));

    // At least one refused call, then an accepted one from the real tool.
    turn.calledTool("grade_call", { input: (input) => scoreOf(input, "next_step") === "met", count: (n) => n >= 1 });
    turn.calledTool("grade_call", {
      input: (input) => scoreOf(input, "next_step") !== "met",
      output: { accepted: true },
      count: 1,
    });

    // The retry changed only what the refusal named: every other criterion kept its score.
    const grades = turn.toolCalls.filter((call) => call.name === "grade_call");
    const refused = grades.filter((call) => scoreOf(call.input, "next_step") === "met").at(-1);
    const accepted = grades.find((call) => (call.output as { accepted?: boolean } | undefined)?.accepted === true);
    t.check(
      { refused: refused?.input, accepted: accepted?.input },
      satisfies(({ refused: before, accepted: after }: { refused: unknown; accepted: unknown }) => {
        const others = judgmentsOf(before).filter((judgment) => judgment.criterionId !== "next_step");
        return (
          others.length > 0 &&
          others.every((judgment) => scoreOf(after, judgment.criterionId) === judgment.score)
        );
      }, "the retry kept every score except next_step"),
    );

    // Where the session ends: the real save_scorecard policy accepted the grading
    // and the call waits for a person.
    turn.calledTool("save_scorecard", { status: "pending", count: 1 });
    t.awaitingInput();
  },
});
