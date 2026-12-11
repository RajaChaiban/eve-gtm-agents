// Shared by the test files. Not a test: the name does not end in .test.ts.

import type { CoachingPoint, Judgment, Transcript, Turn } from "../agent/lib/types.ts";

export const rep = (text: string, name = "Rep One"): Turn => ({ speaker: "rep", name, text });
export const prospect = (text: string, name = "Buyer One"): Turn => ({ speaker: "prospect", name, text });

export function call(turns: Turn[], id = "CALL-T"): Transcript {
  return {
    id,
    title: "Test call",
    date: "2026-03-02",
    rep: "Rep One",
    account: { name: "Testco", domain: "testco.example" },
    turns,
  };
}

/** A hand-made grading of fixture CALL-1001 in which every criterion is met. */
export const strongCallJudgments: Judgment[] = [
  {
    criterionId: "confirmed_pain",
    evidenceQuote:
      "So the pain is that releases take 45 minutes, fail one time in five, and nobody owns the scripts anymore. Did I get that right?",
    reasoning: "The rep played the problem back and asked for confirmation.",
    score: "met",
  },
  {
    criterionId: "deployment_setup",
    evidenceQuote: "How do you deploy today? Is that your own scripts or a hosted pipeline?",
    reasoning: "A direct question about the current setup.",
    score: "met",
  },
  {
    criterionId: "quantified_impact",
    evidenceQuote: "A release takes about 45 minutes and fails roughly one time in five.",
    reasoning: "The prospect gave minutes and a failure rate.",
    score: "met",
  },
  {
    criterionId: "customer_story",
    evidenceQuote: "Tallgrass Software was in a similar place: home-grown scripts and 40-minute deploys.",
    reasoning: "A listed customer, tied to the same situation.",
    score: "met",
  },
  {
    criterionId: "decision_process",
    evidenceQuote: "Who else needs to be involved in the decision besides you and the CTO?",
    reasoning: "The rep asked who else decides.",
    score: "met",
  },
  {
    criterionId: "next_step",
    evidenceQuote:
      "Shall we do a technical session with you, Marcus and our solutions engineer on Thursday, March 12 at 10am?",
    reasoning: "A named next step with a weekday and a date, accepted in the next turn.",
    score: "met",
  },
];

export const twoCoachingPoints: CoachingPoint[] = [
  {
    focus: "quantified_impact",
    advice: "After 'two bad evenings a week', ask what an evening of rework costs the team in money.",
  },
  {
    focus: "talk_share",
    advice: "Keep leaving room: after the Tallgrass story, stop and ask how it compares with their setup.",
  },
];

/** Replace one judgment in a list, by criterion id. */
export function withJudgment(judgments: Judgment[], change: Partial<Judgment> & { criterionId: string }): Judgment[] {
  return judgments.map((judgment) =>
    judgment.criterionId === change.criterionId ? { ...judgment, ...change } : judgment,
  );
}
