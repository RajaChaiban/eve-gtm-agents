import { defineTool } from "eve/tools";
import { always } from "eve/tools/approval";
import { z } from "zod";
import { getCrmSync } from "../lib/crm.ts";
import { getLeadWriter } from "../lib/lead-writer.ts";
import { getReplyDataProvider } from "../lib/providers.ts";
import { approvalPrompt } from "../lib/rules.ts";
import { applyLeadUpdate, refusalBeforeApproval } from "../lib/triage.ts";
import { LABELS } from "../lib/types.ts";

// The input holds no field of the lead record. The model cannot set a status,
// a date or a flag: it can only name a reply and one of six labels.
const inputSchema = z.object({
  replyId: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[A-Za-z0-9_-]+$/, "A Reply ID has only letters, digits, _ and -.")
    .describe("The same Reply ID given to label_reply."),
  label: z.enum(LABELS).describe("The label that label_reply accepted."),
});

const askAPerson = always();

export default defineTool({
  description:
    "Write the change for an accepted label to the lead record (and, when a CRM is connected, to the CRM). " +
    "Pass only the replyId and the label that label_reply accepted; code builds the change. Code checks every " +
    "call before a person sees it: a call with no accepted label for the reply, a different label, or no lead " +
    "record is refused with the reason and no person is asked. A call that passes waits for a person to approve or deny it.",
  inputSchema,
  // The lead record is an outward write. The policy first refuses, without a
  // person, a call that execute would refuse anyway; every other call pauses for
  // a person: always(). execute checks again and writes only the change
  // label_reply showed, refusing if it would now differ.
  approval: {
    request: async (ctx) => {
      // eve may call a policy without usable input. Then keep the gate; execute checks again.
      const input = inputSchema.safeParse(ctx.toolInput);
      if (!input.success) return askAPerson(ctx);
      let refusal: string | null;
      try {
        refusal = await refusalBeforeApproval(input.data, getLeadWriter(), ctx.session.id);
      } catch {
        // Could not read the label record: keep the gate, execute checks again.
        return askAPerson(ctx);
      }
      if (refusal === null) return askAPerson(ctx);
      return { type: "denied", reason: `Refused by code, not by a person. ${refusal}` };
    },
    prompt: ({ input }) => {
      const crm = getCrmSync();
      const base = approvalPrompt(input.replyId, input.label);
      return crm === null ? base : `${base} ${crm.describeWrites(input.label)}`;
    },
  },
  async execute(input, ctx) {
    return applyLeadUpdate(input, getReplyDataProvider(), getLeadWriter(), getCrmSync(), ctx.session.id);
  },
});
