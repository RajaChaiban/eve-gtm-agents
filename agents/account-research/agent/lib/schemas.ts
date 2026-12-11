// Zod schemas shared by more than one tool. They check shape only; counts,
// limits, the text rules, source ids and the fit level are checked by validateBrief() in
// rules.ts so that a refusal can tell the model exactly what to fix.

import { z } from "zod";
import { FITS } from "./types.ts";

const claimSchema = z.object({
  text: z
    .string()
    .describe("One sentence stating one thing, on one line, with no square brackets and no source ids in any form."),
  sourceIds: z
    .array(z.string())
    .describe("Ids of the sources this sentence rests on, copied exactly from gather_sources."),
});

// Key order is deliberate: the evidence sections come first and `fit` last, so
// the fit level follows from what was written instead of being justified afterwards.
export const briefSchema = z.object({
  whatTheyDo: z.array(claimSchema).describe("1 to 3 claims: what the company sells and to whom."),
  whyHarborFits: z.array(claimSchema).describe("0 to 3 claims: why Harbor might fit. Empty if it does not."),
  likelyPains: z.array(claimSchema).describe("0 to 3 claims: pains the sources point to."),
  risks: z.array(claimSchema).describe("0 to 3 claims: what could block or slow a deal."),
  questions: z.array(z.string()).describe("Exactly three questions for the call: one question each, on one line, ending in '?', with no source ids."),
  fit: z.enum(FITS).describe("Decide this last, from the sections above."),
});

export const domainSchema = z
  .string()
  .min(1)
  .describe("The account's domain exactly as find_account returned it, for example tallgrass.example.");
