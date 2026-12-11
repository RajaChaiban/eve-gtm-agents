import { defineTool } from "eve/tools";
import { z } from "zod";
import { getCallProvider } from "../lib/providers.ts";
import { computeMeasures, gradability } from "../lib/rules.ts";
import { CUSTOMER_STORIES, RUBRIC, TARGETS } from "../lib/talk-track.ts";

export default defineTool({
  description:
    "Get one call transcript with numbered turns, the measures computed from it (rep talk share, " +
    "rep questions, longest rep monologue, competitor mentions) and the rubric to grade against. " +
    "Call this first. The measures and `gradable` are facts: do not recount or overrule them.",
  inputSchema: z.object({
    callId: z.string().min(1).describe("Call id, for example CALL-1001."),
  }),
  async execute({ callId }) {
    const provider = getCallProvider();
    const call = await provider.getCall(callId);
    if (call === null) {
      const known = await provider.listCalls();
      return { found: false as const, callId, knownCallIds: known.map((summary) => summary.id) };
    }
    const check = gradability(call);
    return {
      found: true as const,
      callId: call.id,
      title: call.title,
      date: call.date,
      rep: call.rep,
      account: call.account.name,
      gradable: check.gradable,
      notGradableReason: check.gradable ? null : check.reason,
      measures: computeMeasures(call),
      targets: TARGETS,
      rubric: RUBRIC,
      customerStories: CUSTOMER_STORIES,
      turns: call.turns.map((turn, index) => ({ turn: index + 1, ...turn })),
    };
  },
});
