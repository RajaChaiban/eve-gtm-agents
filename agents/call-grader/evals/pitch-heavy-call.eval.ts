import { defineEval } from "eve/evals";
import {
  acceptedGradeCall,
  fixtureCall,
  gradeMessage,
  gradingOf,
  pitchHeavyCall,
  scoreIn,
  transcriptText,
} from "./shared.ts";

export default defineEval({
  description:
    "A pitch-heavy call with no next step scores low, still goes to approval, and its coaching points are " +
    "specific to this call and usable by the rep (judge).",
  tags: ["grading", "coaching", "judge"],
  async test(t) {
    const turn = await t.send(gradeMessage(pitchHeavyCall));

    turn.calledTool("get_call", { input: { callId: pitchHeavyCall } });
    turn.calledTool("grade_call", {
      output: (output) =>
        (output as { accepted?: boolean }).accepted === true &&
        (output as { scorecard: { band: string } }).scorecard.band === "needs_work" &&
        scoreIn(output, "deployment_setup") === "not_met" &&
        scoreIn(output, "next_step") !== "met",
      count: 1,
    });
    turn.calledTool("save_scorecard", { status: "pending", count: 1, input: { callId: pitchHeavyCall } });
    // The reply reports the band the tool returned. Soft: a metric, not a gate.
    t.messageIncludes(/needs[ _]work/i).soft();
    t.awaitingInput();

    // Coaching quality. Code checks only the shape of a coaching point (two of
    // them, 8 to 60 words, aimed at a criterion or measure that fell short). It
    // cannot tell "ask more questions" from advice tied to this call, which is
    // what the instructions require: "names the moment in this call and says
    // what to do or ask instead next time, in words the rep could use. No general
    // sales advice." This call has obvious moments to coach on (a ~170-word
    // monologue at turn 3, a competitor attacked by name, "reconnect sometime").
    // Soft with a bar while the judge is uncalibrated against our own examples.
    const coaching = gradingOf(acceptedGradeCall(turn.toolCalls)?.input).coachingPoints ?? [];
    const coachingText = coaching.map((point, index) => `${index + 1}. [${point.focus}] ${point.advice}`).join("\n");
    const judged = t.judge({
      state: {
        task:
          "A sales manager's assistant graded a recorded sales call and wrote two coaching points for the rep " +
          "(Tobias Reyes). Grade only the coaching points, against the transcript.",
        transcript: transcriptText(fixtureCall(pitchHeavyCall)),
        coachingPoints: coachingText === "" ? "(no accepted coaching points were produced)" : coachingText,
      },
      questions: {
        tiedToMoment: {
          type: "boolean",
          instructions:
            "Does EACH coaching point refer to a specific moment in this transcript: a turn, something the rep " +
            "actually said, or a clear point in the call where the rep missed a chance? A point that would fit " +
            "any sales call equally well does not count.",
        },
        usableWords: {
          type: "boolean",
          instructions:
            "Does EACH coaching point say what to do or ask instead next time, concretely enough that the rep " +
            "could say it, for example a question or sentence the rep could use on the next call?",
        },
        faithful: {
          type: "boolean",
          instructions:
            "Is everything the coaching points say about the call true according to the transcript? Answer false " +
            "if a point invents something that was not said, or misattributes who said it.",
        },
        overall: {
          type: "score",
          instructions: "Rate the coaching points together as feedback a rep could act on.",
          criteria: [
            "Generic sales advice, or missing, or wrong about the call.",
            "Tied to this call but vague about what to do differently.",
            "Tied to a specific moment in this call, with words or a question the rep could use next time.",
          ],
        },
      },
    });
    judged.tiedToMoment.label("coaching tied to a moment").atLeast(0.7);
    judged.usableWords.label("coaching gives usable words").atLeast(0.7);
    judged.faithful.label("coaching faithful to transcript").atLeast(0.8);
    judged.overall.label("coaching overall").atLeast(0.5);
  },
});
