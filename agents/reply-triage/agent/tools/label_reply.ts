import { defineTool } from "eve/tools";
import { z } from "zod";
import { getLeadWriter } from "../lib/lead-writer.ts";
import { getReplyDataProvider } from "../lib/providers.ts";
import { labelReply } from "../lib/triage.ts";
import { LABELS } from "../lib/types.ts";

export default defineTool({
  description:
    "Record the label for one inbound reply. Give the reasons first, then the label. " +
    "Code checks the label against fixed signals (automatic-reply headers, explicit opt-out wording) " +
    "and works out the change to the lead record; you do not write that change. " +
    "If it returns accepted: false with allowedLabels, pick one of them and call it again.",
  // Key order is deliberate: the model writes `reasons` before `label`,
  // so the label follows from the reasons instead of being justified afterwards.
  inputSchema: z.object({
    replyId: z.string().min(1).describe("The Reply ID from the message, for example rpl_001."),
    reasons: z
      .array(z.string().min(1))
      .min(1)
      .max(4)
      .describe("One short sentence each. Quote or point to the sender's own words, not the quoted earlier email."),
    label: z.enum(LABELS).describe("Decide this last, from the reasons above. Exactly one."),
  }),
  // No approval here, on purpose. The only outward write this tool makes is adding
  // an address to the do-not-contact list, and an opt-out must not wait for anyone.
  // It also records the accepted label, which apply_lead_update checks against.
  async execute(input) {
    return labelReply(input, getReplyDataProvider(), getLeadWriter());
  },
});
