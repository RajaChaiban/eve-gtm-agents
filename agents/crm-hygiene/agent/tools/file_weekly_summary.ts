import { defineTool } from "eve/tools";
import { z } from "zod";
import { loadCurrent } from "../lib/current.ts";
import { getOutbox, writeId } from "../lib/outbox.ts";
import { HIGHLIGHT_MAX_WORDS, standingDecision, SUMMARY_MAX_WORDS, validateSummary } from "../lib/rules.ts";

export default defineTool({
  description:
    "File the weekly hygiene summary for the revenue operations team. Call it once, after the " +
    "keep decisions are recorded. The tool adds the counts and the recorded decisions itself, " +
    "so write only the highlights and a short summary. It changes nothing in the CRM. If it " +
    "returns accepted: false, fix the problem and call it again.",
  inputSchema: z.object({
    highlights: z
      .array(z.string().min(1))
      .min(1)
      .max(5)
      .describe(`The few things a person should look at first, at most ${HIGHLIGHT_MAX_WORDS} words each.`),
    summary: z
      .string()
      .min(1)
      .describe(`Plain text, at most ${SUMMARY_MAX_WORDS} words. Any record id you mention must exist in the CRM.`),
  }),
  async execute({ highlights, summary }, ctx) {
    const outbox = getOutbox();
    const { snapshot, scan } = await loadCurrent(outbox);
    const check = validateSummary(snapshot, summary, highlights);
    if (!check.ok) {
      return { accepted: false as const, problem: check.problem, allowedValues: check.allowedValues };
    }
    const latest = await outbox.latestDecisions();
    // Only decisions for open pairs that the rules still allow belong in this week's summary.
    const decisions = scan.duplicates.flatMap((pair) => {
      const decision = standingDecision(scan, latest.get(pair.pairId));
      return decision ? [{ pairId: pair.pairId, reasons: decision.reasons, keepId: decision.keepId }] : [];
    });
    const { outcome, record } = await outbox.saveSummary(writeId(ctx.session.id, ctx.callId), {
      highlights,
      summary,
      counts: scan.counts,
      decisions,
    });
    if (outcome === "conflict") {
      return { accepted: false as const, problem: `Id ${record.id} already holds a different summary. Nothing was recorded.` };
    }
    return {
      accepted: true as const,
      id: record.id,
      status: record.status,
      counts: scan.counts,
      decisionsIncluded: decisions.length,
      pairsWithoutDecision: scan.duplicates.length - decisions.length,
    };
  },
});
