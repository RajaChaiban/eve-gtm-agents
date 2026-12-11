import { defineTool } from "eve/tools";
import { z } from "zod";
import { ROUTES, findRoute } from "../lib/routes.ts";
import { detectInputs, keywordVerdict, matchRoutes, missingInputs } from "../lib/rules.ts";

export default defineTool({
  description:
    "Look a request up in the routing table. Returns the agents whose signal words or record ids appear " +
    "in it, best first, and for each one any input it needs that the request does not contain. Also lists " +
    "the email addresses and record ids found, with the seller's own @harbor.example addresses kept apart " +
    "from the lead's. The match is a keyword count: a starting point for your judgment, not the answer. " +
    "Call it once per request, with the request text unchanged.",
  inputSchema: z.object({
    request: z.string().min(1).describe("The user's request, word for word."),
  }),
  async execute({ request }) {
    const matches = matchRoutes(request);
    return {
      keywordVerdict: keywordVerdict(matches),
      candidates: matches.map((match) => ({
        ...match,
        handles: findRoute(match.agent)?.handles ?? "",
        missingInputs: missingInputs(match.agent, request),
      })),
      found: detectInputs(request),
      allAgents: ROUTES.map((route) => route.agent),
    };
  },
});
