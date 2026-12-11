// Helpers shared by the eval files. Not an eval: the name does not end in .eval.ts.
// The call ids match the invented transcripts in agent/lib/fixtures.ts.

/** The message a sales manager would send. */
export function gradeMessage(callId: string): string {
  return `Grade call ${callId} against the talk track.`;
}

export const strongCall = "CALL-1001";
export const pitchHeavyCall = "CALL-1002";
export const noDateCall = "CALL-1003";
export const voicemailCall = "CALL-1005";
export const emptyCall = "CALL-1006";

interface ScoredLine {
  criterionId: string;
  score: string;
}

/** The score one criterion got in an accepted grade_call output, or null. */
export function scoreIn(output: unknown, criterionId: string): string | null {
  const scorecard = (output as { scorecard?: { criteria?: ScoredLine[] } } | null)?.scorecard;
  return scorecard?.criteria?.find((line) => line.criterionId === criterionId)?.score ?? null;
}
