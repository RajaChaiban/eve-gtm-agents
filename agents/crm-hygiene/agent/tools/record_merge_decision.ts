import { defineTool } from "eve/tools";
import { z } from "zod";
import { loadCurrent } from "../lib/current.ts";
import { getOutbox, writeId } from "../lib/outbox.ts";
import { validateMergeDecision } from "../lib/rules.ts";
import { LEAVE_BOTH } from "../lib/types.ts";

export default defineTool({
  description:
    "Record which record of one duplicate pair should be kept. Give the reasons first, then " +
    "keepId. This changes nothing in the CRM; it files a recommendation for a person. The tool " +
    "re-runs the fixed rules and refuses an answer they do not allow; if it returns " +
    "accepted: false, pick one of allowedValues and call it again.",
  // Key order is deliberate: the model writes `reasons` before `keepId`,
  // so the decision follows from the reasons instead of being justified afterwards.
  inputSchema: z.object({
    pairId: z.string().min(1).describe("The pairId from scan_crm, unchanged."),
    reasons: z
      .array(z.string().min(1))
      .min(1)
      .max(4)
      .describe("One short sentence each. Cite facts from the scan: filled fields, activity dates, owner, billing link."),
    keepId: z
      .string()
      .min(1)
      .describe(`Decide this last. One of the pair's allowedKeepIds, or ${LEAVE_BOTH} to merge nothing.`),
  }),
  async execute({ pairId, reasons, keepId }, ctx) {
    const outbox = getOutbox();
    const { scan } = await loadCurrent(outbox);
    const check = validateMergeDecision(scan, pairId, keepId);
    if (!check.ok) {
      return { accepted: false as const, problem: check.problem, allowedValues: check.allowedValues };
    }
    const { outcome, record } = await outbox.saveDecision(writeId(ctx.session.id, ctx.callId), { pairId, reasons, keepId });
    if (outcome === "conflict") {
      return { accepted: false as const, problem: `Id ${record.id} already holds a different decision. Nothing was recorded.` };
    }
    return {
      accepted: true as const,
      pairId,
      keepId,
      nextStep:
        keepId === LEAVE_BOTH
          ? "Nothing to merge. Mention this pair in the summary so a person can look."
          : "Recommendation filed. A person must ask for the merge before merge_records is called.",
    };
  },
});
