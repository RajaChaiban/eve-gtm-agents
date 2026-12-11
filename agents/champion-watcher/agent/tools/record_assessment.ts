import { isScheduleAuth } from "eve/schedules";
import { defineTool } from "eve/tools";
import { z } from "zod";
import { getChampionDataProvider } from "../lib/providers.ts";
import { nextStep, validateAction } from "../lib/rules.ts";
import { ACTIONS } from "../lib/types.ts";
import { findChange } from "../lib/watch.ts";

export default defineTool({
  description:
    "Check your decision about one champion's change against the fixed rules and get the next " +
    "step. Give the reasons first, then the action. Nothing is stored. If it returns " +
    "accepted: false, pick one of the returned allowedActions and call it again.",
  // Key order is deliberate: the model writes `reasons` before `action`,
  // so the decision follows from the reasons instead of being justified afterwards.
  inputSchema: z.object({
    championId: z.string().min(1).describe("The championId from check_champions."),
    reasons: z
      .array(z.string().min(1))
      .min(1)
      .max(5)
      .describe("One short sentence each. Cite a field from check_champions or the relationship notes."),
    action: z
      .enum(ACTIONS)
      .describe("Decide this last. OUTREACH = alert plus an email draft to the champion. ALERT_ONLY = alert only."),
  }),
  async execute({ championId, reasons, action }, ctx) {
    const change = await findChange(getChampionDataProvider(), championId);
    if (!change.ok) return { accepted: false as const, problem: change.problem, allowedActions: [] };
    const check = validateAction(action, change.report);
    if (!check.ok) {
      return { accepted: false as const, problem: check.problem, allowedActions: change.report.allowedActions };
    }
    const mode = isScheduleAuth(ctx.session.auth.current) ? "scheduled" : "interactive";
    return { accepted: true as const, championId: change.report.championId, action, reasons, nextStep: nextStep(action, mode) };
  },
});
