// Zod schemas shared by grade_call and save_scorecard. Both tools take the same
// grading, so a scorecard cannot be saved in a form that was never checked.

import { z } from "zod";
import { ADVICE, QUOTE, RUBRIC } from "./talk-track.ts";
import { MEASURE_IDS, SCORES } from "./types.ts";

const criterionIds = RUBRIC.map((criterion) => criterion.id).join(", ");

// Key order is deliberate: the model writes the evidence quote, then its
// reasoning, then the score, so the score follows from the evidence.
export const judgmentSchema = z.object({
  criterionId: z.string().min(1).describe(`One of: ${criterionIds}.`),
  evidenceQuote: z
    .string()
    .describe(
      `Words copied exactly from ONE turn of the transcript, ${QUOTE.minWords} to ${QUOTE.maxWords} words. ` +
        "No rewording, no '...'. Use an empty string only when nothing in the call relates to this criterion.",
    ),
  reasoning: z
    .string()
    .trim()
    .min(1)
    .max(300)
    .describe("One sentence, at most 300 characters: what the quote shows about this criterion."),
  score: z.enum(SCORES).describe("Decide this last, from the quote and the reasoning above."),
});

export const coachingPointSchema = z.object({
  focus: z
    .string()
    .min(1)
    .describe(`What the point is about: a criterion id (${criterionIds}) or a measure id (${MEASURE_IDS.join(", ")}).`),
  advice: z
    .string()
    .min(1)
    .describe(
      `${ADVICE.minWords} to ${ADVICE.maxWords} words to the rep: what to do differently on the next call, ` +
        "tied to a moment in this one.",
    ),
});

export const gradingSchema = z.object({
  callId: z.string().trim().min(1).describe("The call id from get_call, for example CALL-1001."),
  judgments: z.array(judgmentSchema).min(1).max(12).describe("One judgment per rubric criterion."),
  coachingPoints: z.array(coachingPointSchema).min(1).max(4).describe("Exactly two coaching points."),
});

export type Grading = z.infer<typeof gradingSchema>;
