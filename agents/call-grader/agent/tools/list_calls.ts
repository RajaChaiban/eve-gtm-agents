import { defineTool } from "eve/tools";
import { z } from "zod";
import { getCallProvider } from "../lib/providers.ts";

export default defineTool({
  description:
    "List recorded sales calls, newest first, to find a call id. Optionally filter by rep name or " +
    "account name. Use this only when the user did not give a call id.",
  inputSchema: z.object({
    rep: z.string().optional().describe("Part of the rep's name, for example Dana."),
    account: z.string().optional().describe("Part of the account name or its domain."),
  }),
  async execute({ rep, account }) {
    const calls = await getCallProvider().listCalls({ rep, account });
    return { count: calls.length, calls };
  },
});
