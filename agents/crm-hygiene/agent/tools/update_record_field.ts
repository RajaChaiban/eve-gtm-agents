import { isScheduleAuth } from "eve/schedules";
import { defineTool } from "eve/tools";
import { always } from "eve/tools/approval";
import { z } from "zod";
import { SCHEDULED_RUN_NOTE } from "../lib/current.ts";
import { getOutbox, writeId } from "../lib/outbox.ts";
import { fieldUpdatePrompt } from "../lib/rules.ts";
import { RECORD_KINDS } from "../lib/types.ts";
import { checkFieldUpdate, recordFieldUpdate } from "../lib/writes.ts";

const inputSchema = z.object({
  kind: z.enum(RECORD_KINDS),
  id: z.string().min(1).describe("The record id, for example c_203 or a_103."),
  field: z.string().min(1).describe("The field name exactly as it appears in the scan, for example ownerId."),
  reason: z.string().min(1).max(300).describe("Where the value comes from, for the approver."),
  value: z.string().min(1).describe("The new value."),
});

const askAPerson = always();

export default defineTool({
  description:
    "Set one field on one contact or account in the CRM, to fix a problem the scan found: an " +
    "empty required field, an invalid email or domain, an inactive or unknown owner, or an " +
    "accountId that points at no account. Use only a value a person gave you or one copied from " +
    "the record's duplicate; never invent one. Code checks every call before a person sees it " +
    "and refuses fields the scan did not flag and values that are not valid (for ownerId, an " +
    "active user id). Once recorded, the value is part of every later scan, so a fixed field is " +
    "no longer flagged and cannot be set again. A call that passes waits for a person to approve " +
    "or deny it. Refused in scheduled runs.",
  inputSchema,
  // An outward write. Same gate as merge_records: refused in code first, then always().
  approval: {
    request: async (ctx) => {
      if (isScheduleAuth(ctx.session.auth.current)) return { type: "denied", reason: SCHEDULED_RUN_NOTE };
      const input = inputSchema.safeParse(ctx.toolInput);
      if (!input.success) return askAPerson(ctx);
      const result = await checkFieldUpdate(getOutbox(), input.data);
      if (result.ok) return askAPerson(ctx);
      return { type: "denied", reason: `Refused by Harbor's rules in code, not by a person. ${result.problem}` };
    },
    prompt: ({ input }) => fieldUpdatePrompt(input),
  },
  async execute({ kind, id, field, reason, value }, ctx) {
    // Checked again in the same step as the append, so two approved values for
    // one field cannot both be recorded.
    const result = await recordFieldUpdate(getOutbox(), writeId(ctx.session.id, ctx.callId), {
      kind,
      id,
      field,
      value,
      reason,
    });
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
