// Zod schemas shared by more than one tool.

import { z } from "zod";
import { LIMITS } from "./rules.ts";

export const opportunityIdSchema = z
  .string()
  .min(1)
  .describe("The opportunity id, for example OPP-1003.");

export const evidenceSchema = z
  .array(
    z.object({
      sourceId: z.string().min(1).describe("Id of the source the quote is copied from, for example OPP-1003-E2."),
      quote: z
        .string()
        .min(1)
        .describe("One continuous span copied word for word from that source. No paraphrase, no ellipsis."),
    }),
  )
  .min(1)
  .max(LIMITS.maxQuotes)
  .describe(
    `${LIMITS.minQuotes} to ${LIMITS.maxQuotes} quotes that show why the deal was lost. ` +
      "Code checks each one against its source.",
  );
