import { isScheduleAuth } from "eve/schedules";
import { defineTool } from "eve/tools";
import { always } from "eve/tools/approval";
import { z } from "zod";
import { SCHEDULED_RUN_NOTE } from "../lib/current.ts";
import { getOutbox, writeId } from "../lib/outbox.ts";
import { mergePrompt } from "../lib/rules.ts";
import { checkMerge, recordMerge } from "../lib/writes.ts";

const inputSchema = z.object({
  pairId: z.string().min(1).describe("The pairId from scan_crm, unchanged."),
  reason: z.string().min(1).max(300).describe("One or two sentences the approver reads: why this record is kept."),
  keepId: z.string().min(1).describe("The record that survives. Must be one of the pair's allowedKeepIds."),
});

const askAPerson = always();

export default defineTool({
  description:
    "Merge one duplicate pair in the CRM, keeping keepId and merging the other record into it. " +
    "Call it only when a person asked for this merge. Code checks every call before a person " +
    "sees it: the pair must be an open duplicate (not already merged) and keepId one of its " +
    "allowedKeepIds. A call that fails is refused with the reason and no person is asked. A call " +
    "that passes waits for a person to approve or deny it, and is checked once more as it is " +
    "recorded. Refused in scheduled runs.",
  inputSchema,
  // An outward write. The policy refuses scheduled runs and calls the rules
  // forbid, so a person is never asked to approve them; every other call
  // pauses for a person: always().
  approval: {
    request: async (ctx) => {
      if (isScheduleAuth(ctx.session.auth.current)) return { type: "denied", reason: SCHEDULED_RUN_NOTE };
      // eve may call a policy without usable input. Then keep the gate; execute checks again.
      const input = inputSchema.safeParse(ctx.toolInput);
      if (!input.success) return askAPerson(ctx);
      const result = await checkMerge(getOutbox(), input.data);
      if (result.ok) return askAPerson(ctx);
      return { type: "denied", reason: `Refused by Harbor's rules in code, not by a person. ${result.problem}` };
    },
    prompt: ({ input }) => mergePrompt(input),
  },
  async execute({ pairId, reason, keepId }, ctx) {
    // Checked again as the write is recorded, in the same step as the append: the
    // outbox may have changed while the call waited, or another call may be
    // recording the opposite merge right now. callId is unique only within a
    // session and the outbox is shared by all sessions, so the id carries both.
    const result = await recordMerge(getOutbox(), writeId(ctx.session.id, ctx.callId), { pairId, keepId, reason });
    if (result.outcome === "refused") {
      return { accepted: false as const, problem: result.problem, allowedValues: result.allowedValues };
    }
    if (result.outcome === "conflict") {
      return {
        accepted: false as const,
        problem: `Write id ${result.record.id} already holds a different write. Nothing was recorded.`,
      };
    }
    return { accepted: true as const, ...result.record };
  },
});
