import { isScheduleAuth } from "eve/schedules";
import { defineTool } from "eve/tools";
import { z } from "zod";
import { loadCurrent, SCHEDULED_RUN_NOTE } from "../lib/current.ts";
import { getOutbox } from "../lib/outbox.ts";
import { standingDecision } from "../lib/rules.ts";

export default defineTool({
  description:
    "Run Harbor's fixed CRM hygiene rules over all contacts and accounts. Call this first. " +
    "Returns open duplicate pairs (both records, how they matched, `allowedKeepIds`, " +
    "`moreRecentlyActiveId` and `olderId`), pairs already merged, records with empty required " +
    "fields, filled emails or domains that are not valid (`invalidFields`), contacts whose " +
    "account does not exist, and records whose owner is inactive or unknown. Merges and field " +
    "updates already recorded are applied first. The result is computed in code: treat it as " +
    "fact. A pair's `recordedDecision` is the keep decision on file that the rules still allow, " +
    "or null. `scheduledRun` says whether write tools are available in this run.",
  inputSchema: z.object({}),
  async execute(_input, ctx) {
    const outbox = getOutbox();
    const [{ scan }, decisions] = await Promise.all([loadCurrent(outbox), outbox.latestDecisions()]);
    const scheduledRun = isScheduleAuth(ctx.session.auth.current);
    return {
      scheduledRun,
      ...(scheduledRun ? { note: SCHEDULED_RUN_NOTE } : {}),
      ...scan,
      duplicates: scan.duplicates.map((pair) => {
        const decision = standingDecision(scan, decisions.get(pair.pairId));
        return {
          ...pair,
          recordedDecision: decision ? { keepId: decision.keepId, reasons: decision.reasons } : null,
        };
      }),
    };
  },
});
