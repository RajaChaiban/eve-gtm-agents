// Zod pieces shared by more than one tool. The enums come from ./types.ts, so
// the model can only choose values the code knows how to handle.

import { z } from "zod";
import { PERIODS, SEGMENTS } from "./types.ts";

export const ownerField = z
  .string()
  .trim()
  .min(1)
  .describe(
    "An opportunity owner's full name, or a first or last name that only one owner has, " +
      "for example \"Dana Whitfield\", \"Dana\" or \"Whitfield\". Initials do not match.",
  );

export const segmentField = z.enum(SEGMENTS);

export const periodField = z.enum(PERIODS);

const isoDateField = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD.");

/** A date window for the query tool: a named period, or explicit bounds. Checked by resolveDateFilter. */
export const dateFilterField = z.object({
  period: periodField
    .optional()
    .describe(
      "A named period, resolved in code against the as-of date. last_30_days and next_30_days " +
        "are 30 calendar days including the as-of date.",
    ),
  from: isoDateField.optional().describe("On or after this date, YYYY-MM-DD. Only a date the user stated."),
  to: isoDateField.optional().describe("On or before this date, YYYY-MM-DD. Only a date the user stated."),
});
