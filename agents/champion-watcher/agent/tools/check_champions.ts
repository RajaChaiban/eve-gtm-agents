import { isScheduleAuth } from "eve/schedules";
import { defineTool } from "eve/tools";
import { z } from "zod";
import { getChampionDataProvider } from "../lib/providers.ts";
import { getOutbox, getReviewQueue, handledKeys } from "../lib/store.ts";
import { runCheck } from "../lib/watch.ts";

export default defineTool({
  description:
    "Compare the champions on file with the current-employment source and return the changes: " +
    "MOVED, LEFT_UNKNOWN or PROMOTED. For a move it also returns whether the new company fits " +
    "Harbor's ideal customer and whether it is already a customer or open opportunity. Call this " +
    "first. Everything in the result is computed in code: treat it as fact.",
  inputSchema: z.object({
    championId: z
      .string()
      .min(1)
      .optional()
      .describe("Check only this champion, for example ch_001. Leave out to check everyone."),
  }),
  async execute({ championId }, ctx) {
    // A schedule runs as the app identity; such a session has nobody to approve anything.
    const mode = isScheduleAuth(ctx.session.auth.current) ? "scheduled" : "interactive";
    const outbox = await getOutbox().list();
    const queue = await getReviewQueue().list();
    return runCheck(getChampionDataProvider(), {
      mode,
      championId,
      handled: {
        alertedKeys: handledKeys(outbox, "alert"),
        queued: new Map(queue.map((item) => [item.changeKey, item])),
      },
    });
  },
});
