import { defineTool } from "eve/tools";
import { always } from "eve/tools/approval";
import { z } from "zod";
import { loadLeadRecord } from "../lib/lead-record.ts";
import { getOutbox } from "../lib/outbox.ts";
import { LIMITS } from "../lib/rules.ts";
import { approvalPrompt, checkSend, type SendRequest } from "../lib/send-rules.ts";

const inputSchema = z.object({
  to: z.email().describe("The lead's email address."),
  followUpNumber: z.number().int().min(1).max(LIMITS.maxFollowUps).describe("The followUpNumber check_draft returned."),
  subject: z.string().min(1).max(LIMITS.maxSubjectChars),
  body: z.string().min(1).describe("Plain-text email body, ready to send."),
});

const askAPerson = always();

/** Re-run every rule on the current record, including emails already in the outbox. */
async function check(request: SendRequest) {
  const { thread, today } = await loadLeadRecord(request.to);
  return checkSend(request, thread, today);
}

export default defineTool({
  description:
    "Send the follow-up email to the lead. Call it once, with the to, followUpNumber, subject and " +
    "body that check_draft accepted. Code checks every call before a person sees it: the " +
    "eligibility rules (including emails already sent) and the draft checks. A call that fails is " +
    "refused with the reasons and no person is asked. A call that passes waits for a person, who " +
    "reads the whole email and approves or denies it.",
  inputSchema,
  // The only outward action this agent has. The policy applies the rules in code
  // first and denies a call that breaks one, so a person is never asked to approve
  // it. Every call that passes pauses for a person: always().
  approval: {
    request: async (ctx) => {
      // eve may call a policy without usable input. Then keep the gate; execute checks again.
      const input = inputSchema.safeParse(ctx.toolInput);
      if (!input.success) return askAPerson(ctx);
      const result = await check(input.data);
      if (result.ok) return askAPerson(ctx);
      return {
        type: "denied",
        reason: `Refused by Harbor's rules in code, not by a person. ${result.problems.join(" ")}`,
      };
    },
    prompt: ({ input }) =>
      approvalPrompt({
        to: input.to.trim().toLowerCase(),
        followUpNumber: input.followUpNumber,
        subject: input.subject.trim(),
        body: input.body.trim(),
      }),
  },
  async execute(input, ctx) {
    // Checked again here: execute must be safe even if the approval setup changes,
    // and the outbox may have changed while the call waited for a person.
    const result = await check(input);
    if (!result.ok) return { sent: false as const, problems: result.problems };

    // callId is unique within a session and the outbox file is shared by all
    // sessions, so the id carries both. A replayed step cannot record twice.
    const { outcome, record } = await getOutbox().append(`${ctx.session.id}:${ctx.callId}`, result.email);
    if (outcome === "conflict") {
      return {
        sent: false as const,
        problems: [`Outbox id ${record.id} already holds a different email. Nothing was recorded.`],
      };
    }
    return {
      sent: true as const,
      status: record.status,
      id: record.id,
      to: record.to,
      followUpNumber: record.followUpNumber,
      recordedAt: record.recordedAt,
    };
  },
});
