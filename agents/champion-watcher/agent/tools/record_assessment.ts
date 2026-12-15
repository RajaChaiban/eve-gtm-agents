import { isScheduleAuth } from "eve/schedules";
import { defineTool } from "eve/tools";
import { z } from "zod";
import { getChampionDataProvider } from "../lib/providers.ts";
import { nextStep, validateAction } from "../lib/rules.ts";
import { getDecisionLog, lockProblem } from "../lib/store.ts";
import { ACTIONS } from "../lib/types.ts";
import { findChange } from "../lib/watch.ts";

export default defineTool({
  description:
    "Record your decision about one champion's change, checked against the fixed rules, and get " +
    "the next step. Give the reasons first, then the action. The decision is stored: the email " +
    "tools refuse an email unless OUTREACH is recorded for the change, and once ALERT_ONLY is " +
    "recorded it cannot be switched to OUTREACH. If it returns accepted: false, pick one of the " +
    "returned allowedActions and call it again.",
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
    const { report } = change;
    const check = validateAction(action, report);
    if (!check.ok) {
      return { accepted: false as const, problem: check.problem, allowedActions: report.allowedActions };
    }
    // Stored per change (and per champion for a judgment ALERT_ONLY), across sessions: a
    // champion the model decided not to email stays un-emailed in later runs too.
    const { outcome, decision } = await getDecisionLog().record({
      id: `${ctx.session.id}:${ctx.callId}`,
      championId: report.championId,
      changeKey: report.changeKey,
      action,
      reasons,
      outreachAllowed: report.allowedActions.includes("OUTREACH"),
    });
    if (outcome === "locked") {
      return {
        accepted: false as const,
        problem: lockProblem(decision, report.championId),
        allowedActions: ["ALERT_ONLY" as const],
      };
    }
    const mode = isScheduleAuth(ctx.session.auth.current) ? "scheduled" : "interactive";
    return {
      accepted: true as const,
      championId: report.championId,
      action: decision.action,
      reasons: decision.reasons,
      nextStep: nextStep(decision.action, mode),
    };
  },
});
