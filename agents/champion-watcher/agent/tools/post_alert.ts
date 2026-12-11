import { isScheduleAuth } from "eve/schedules";
import { defineTool } from "eve/tools";
import { always } from "eve/tools/approval";
import { z } from "zod";
import { checkAlertText, DRAFT_LIMITS } from "../lib/draft-rules.ts";
import { getChampionDataProvider } from "../lib/providers.ts";
import { factLine, scheduledRunRefusal } from "../lib/rules.ts";
import { earlierChangeRecord, getOutbox } from "../lib/store.ts";
import { findChange } from "../lib/watch.ts";

const inputSchema = z.object({
  championId: z.string().min(1).describe("The championId from check_champions."),
  text: z.string().min(1).max(1000).describe("Plain-text alert for the account owner, ready to post."),
});

const askAPerson = always();

/**
 * Re-derive the change, look for an alert another call already posted for it, and check the
 * text. Nothing here trusts an earlier call. `id` is this call's outbox id, which is skipped.
 */
async function check({ championId, text }: z.infer<typeof inputSchema>, id: string) {
  const change = await findChange(getChampionDataProvider(), championId);
  if (!change.ok) return { ok: false as const, problems: [change.problem] };
  const earlier = earlierChangeRecord(await getOutbox().list(), "alert", change.report.changeKey, id);
  if (earlier !== null) {
    return {
      ok: false as const,
      problems: [`An alert for this change of ${championId} was already posted at ${earlier.recordedAt}.`],
    };
  }
  const problems = checkAlertText(text);
  if (problems.length > 0) return { ok: false as const, problems };
  return { ok: true as const, report: change.report };
}

export default defineTool({
  description:
    "Post the alert about one champion's change to the account owner. The recipients come from " +
    `the data, not from you. The alert is at most ${DRAFT_LIMITS.maxAlertWords} words, and a change ` +
    "gets one alert. Code checks every call before a person sees it; a call that fails is refused " +
    "with the reasons and no person is asked: fix it and call again. A call that passes waits for " +
    "a person to approve it. In a scheduled run every call is refused: use queue_for_review.",
  inputSchema,
  // Outward action. The policy refuses a call that breaks a rule, so a person is
  // never asked to approve it; every call that passes pauses for a person.
  approval: {
    request: async (ctx) => {
      // A scheduled run has nobody to approve; asking would fail the whole session.
      const refusal = scheduledRunRefusal(isScheduleAuth(ctx.session.auth.current) ? "scheduled" : "interactive");
      if (refusal !== null) return { type: "denied", reason: refusal };
      // eve may call a policy without usable input. Then keep the gate; execute checks again.
      const input = inputSchema.safeParse(ctx.toolInput);
      if (!input.success) return askAPerson(ctx);
      const result = await check(input.data, `${ctx.session.id}:${ctx.callId}`);
      if (result.ok) return askAPerson(ctx);
      return { type: "denied", reason: `Refused by Harbor's rules in code, not by a person. ${result.problems.join(" ")}` };
    },
    prompt: ({ input }) => `Post this alert about ${input.championId} to the account owner?\n\n${input.text}`,
  },
  async execute(input, ctx) {
    // Checked again here: execute must be safe even if the approval setup changes.
    // callId is unique only within a session and the outbox is shared by all
    // sessions, so the id carries both. A replayed step returns the first record.
    const id = `${ctx.session.id}:${ctx.callId}`;
    const result = await check(input, id);
    if (!result.ok) return { accepted: false as const, problems: result.problems };
    const { report } = result;
    const { outcome, record } = await getOutbox().append({
      id,
      kind: "alert",
      championId: report.championId,
      changeKey: report.changeKey,
      to: report.alertRecipients.map((owner) => owner.email),
      facts: factLine(report),
      text: input.text,
    });
    if (outcome === "conflict") {
      return { accepted: false as const, problems: [`Outbox id ${record.id} already holds a different record. Nothing was recorded.`] };
    }
    if (outcome === "duplicate_change") {
      return {
        accepted: false as const,
        problems: [`An alert for this change of ${report.championId} was already posted at ${record.recordedAt}.`],
      };
    }
    return { accepted: true as const, id: record.id, status: record.status, to: report.alertRecipients };
  },
});
