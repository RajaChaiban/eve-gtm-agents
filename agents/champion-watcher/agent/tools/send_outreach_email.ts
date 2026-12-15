import { isScheduleAuth } from "eve/schedules";
import { defineTool } from "eve/tools";
import { always } from "eve/tools/approval";
import { z } from "zod";
import { checkOutreachEmail, countWords, DRAFT_LIMITS } from "../lib/draft-rules.ts";
import { getChampionDataProvider } from "../lib/providers.ts";
import { scheduledRunRefusal } from "../lib/rules.ts";
import { earlierChangeRecord, getDecisionLog, getOutbox, handledKeys, outreachDecisionProblem } from "../lib/store.ts";
import { findChange } from "../lib/watch.ts";

const inputSchema = z.object({
  championId: z.string().min(1).describe("The championId from check_champions."),
  to: z.email().describe("current.workEmail from check_champions, unchanged."),
  subject: z.string().min(1).max(120),
  body: z.string().min(1).describe("Plain-text email body, ready to send."),
});

const askAPerson = always();

/**
 * Re-derive the change, look for its posted alert, for an email another call already sent for
 * it and for the recorded decision (OUTREACH, not locked by an ALERT_ONLY), and check the draft.
 * Nothing here trusts an earlier call. `id` is this call's outbox id, which is skipped.
 */
async function check(input: z.infer<typeof inputSchema>, id: string) {
  const change = await findChange(getChampionDataProvider(), input.championId);
  if (!change.ok) return { ok: false as const, problems: [change.problem] };
  const records = await getOutbox().list();
  const earlier = earlierChangeRecord(records, "email", change.report.changeKey, id);
  if (earlier !== null) {
    return {
      ok: false as const,
      problems: [`An email for this change of ${input.championId} was already sent at ${earlier.recordedAt}.`],
    };
  }
  // A champion the model decided not to email (the soured-champion case) is refused here,
  // before a person is asked, whatever the rules alone would allow.
  const decided = outreachDecisionProblem(
    await getDecisionLog().list(),
    change.report.championId,
    change.report.changeKey,
  );
  if (decided !== null) return { ok: false as const, problems: [decided] };
  const alerted = handledKeys(records, "alert");
  const problems = checkOutreachEmail(change.report, input, alerted);
  if (problems.length > 0) return { ok: false as const, problems };
  return { ok: true as const, report: change.report };
}

export default defineTool({
  description:
    "Send the outreach email to a champion who moved to a company that fits Harbor. Code checks " +
    "every call before a person sees it: the change's allowedActions must include OUTREACH, `to` " +
    "must be current.workEmail, record_assessment must have recorded OUTREACH for the change (an " +
    "ALERT_ONLY recorded for the champion blocks it), the alert for the same change must already " +
    "be posted, the subject " +
    `is at most ${DRAFT_LIMITS.maxSubjectWords} words with no "Re:", and the body is at most ` +
    `${DRAFT_LIMITS.maxBodyWords} words of plain sentences with no prices, discounts or bullet ` +
    "lists, and a change gets one email. A call that fails is refused with the reasons and no " +
    "person is asked. A call that passes waits for a person, who reads the whole email and " +
    "approves or denies it. In a scheduled run every call is refused: use queue_for_review.",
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
    prompt: ({ input }) =>
      [`Send this email to ${input.to}?`, `Subject: ${input.subject}`, `Body (${countWords(input.body)} words):`, input.body].join(
        "\n",
      ),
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
      kind: "email",
      championId: report.championId,
      changeKey: report.changeKey,
      to: report.current.workEmail!.trim().toLowerCase(),
      subject: input.subject,
      body: input.body,
    });
    if (outcome === "conflict") {
      return { accepted: false as const, problems: [`Outbox id ${record.id} already holds a different record. Nothing was recorded.`] };
    }
    if (outcome === "duplicate_change") {
      return {
        accepted: false as const,
        problems: [`An email for this change of ${report.championId} was already sent at ${record.recordedAt}.`],
      };
    }
    return { accepted: true as const, id: record.id, status: record.status, to: record.to };
  },
});
