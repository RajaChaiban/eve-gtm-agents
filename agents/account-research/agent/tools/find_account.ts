import { defineTool } from "eve/tools";
import { z } from "zod";
import { toToolError } from "../lib/errors.ts";
import { getResearchProvider } from "../lib/providers.ts";
import type { AccountMatch } from "../lib/types.ts";

export default defineTool({
  description:
    "Find the account a rep means from a domain, URL, email address or company name. Call this " +
    "first. status is 'found' (an exact match: use the returned domain), 'ambiguous' (one or more " +
    "candidates that only partly match: ask the rep to pick or confirm, even when there is one), " +
    "'not_found' (say so; do not guess another company) or 'error' (the data source failed: " +
    "follow error.whatToDo).",
  inputSchema: z.object({
    query: z.string().min(1).describe("What the rep typed, for example tallgrass.example or Tallgrass."),
  }),
  async execute({ query }) {
    let match: AccountMatch;
    try {
      match = await getResearchProvider().findAccount(query);
    } catch (error) {
      return { status: "error" as const, query, error: toToolError(error) };
    }
    if (match.status === "found") {
      const { name, domain, industry } = match.account;
      return { status: "found" as const, name, domain, industry };
    }
    if (match.status === "ambiguous") {
      return {
        status: "ambiguous" as const,
        candidates: match.candidates.map(({ name, domain, industry }) => ({ name, domain, industry })),
        ...(match.reason === undefined ? {} : { reason: match.reason }),
      };
    }
    return { status: "not_found" as const, query, ...(match.reason === undefined ? {} : { reason: match.reason }) };
  },
});
