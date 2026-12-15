import { defineTool } from "eve/tools";
import { always } from "eve/tools/approval";
import { z } from "zod";
import { approvalPrompt, checkSend, EMAIL_LIMITS, type SendCheck, type SendRequest } from "../lib/email-rules.ts";
import { checkLead } from "../lib/lead-check.ts";
import { getOutbox } from "../lib/outbox.ts";
import { getLeadDataProvider } from "../lib/providers.ts";
import { leadFormSchema } from "../lib/schemas.ts";

const inputSchema = z.object({
  leadId: z.string().min(1).describe("The leadId that enrich_lead returned."),
  lead: leadFormSchema.describe("The same form fields you gave enrich_lead, unchanged."),
  subject: z.string().min(1).max(120),
  body: z.string().min(1).describe("Plain-text email body, ready to send."),
});

const askAPerson = always();

/** callId is unique to a call within a session and the outbox is shared by all sessions, so the id carries both. */
function outboxId(ctx: { session: { id: string }; callId: string }): string {
  return `${ctx.session.id}:${ctx.callId}`;
}

/**
 * Re-run the rules on the form, check the draft, and check that no other call
 * has recorded a reply to this lead. Nothing here trusts an earlier call. A
 * record under this call's own id is a replay of this call, not another reply.
 */
async function check(request: SendRequest, sendId: string): Promise<SendCheck> {
  const [lead, earlier] = await Promise.all([
    checkLead(getLeadDataProvider(), request.lead),
    getOutbox().findByLead(request.leadId),
  ]);
  // Fails closed: without the lead data nobody can tell a new lead from a
  // customer or a do-not-contact person, so no email goes to a person to approve.
  if (!lead.ok) {
    return {
      ok: false,
      problems: [`${lead.error.message} No email can be sent while the lead data is unavailable; tell the sales team.`],
    };
  }
  return checkSend(request, lead.enrichment, earlier && earlier.id !== sendId ? earlier : undefined);
}

export default defineTool({
  description:
    "Send the reply email to a QUALIFIED lead. It goes to the email address on the form; you " +
    "cannot choose another recipient. Code checks every call before a person sees it: the rules " +
    `must allow QUALIFIED, the subject is at most ${EMAIL_LIMITS.maxSubjectWords} words with no ` +
    `"Re:", the body is at most ${EMAIL_LIMITS.maxBodyWords} words of plain sentences with no ` +
    "prices, discounts or bullet lists, and the subject is one line. One lead gets one email: a call " +
    "for a lead that already has one recorded is refused. A call that fails a check is refused with the reasons " +
    "and no person is asked: fix it and call again. A call that passes waits for a person, who " +
    "reads the whole email and approves or denies it.",
  inputSchema,
  // The only outward action this agent has. The policy first applies the rules
  // in code and denies a call that breaks one, so a person is never asked to
  // approve it. Every call that passes pauses for a person: always().
  approval: {
    request: async (ctx) => {
      // eve may call a policy without usable input. Then keep the gate; execute checks again.
      const input = inputSchema.safeParse(ctx.toolInput);
      if (!input.success) return askAPerson(ctx);
      const result = await check(input.data, outboxId(ctx));
      if (result.ok) return askAPerson(ctx);
      return {
        type: "denied",
        reason: `Refused by Harbor's rules in code, not by a person. ${result.problems.join(" ")}`,
      };
    },
    prompt: ({ input }) =>
      approvalPrompt({ to: input.lead.email.trim().toLowerCase(), subject: input.subject, body: input.body }),
  },
  async execute(input, ctx) {
    // Checked again here: execute must be safe even if the approval setup changes.
    const id = outboxId(ctx);
    const result = await check(input, id);
    if (!result.ok) return { accepted: false as const, problems: result.problems };

    // A replayed step cannot record twice (same id), and a second call for the
    // same lead cannot record a second email, even one approved at the same time.
    const { outcome, record } = await getOutbox().append(id, result.email);
    if (outcome === "conflict") {
      return {
        accepted: false as const,
        problems: [`Outbox id ${record.id} already holds a different email. Nothing was recorded.`],
      };
    }
    if (outcome === "lead_already_recorded") {
      return {
        accepted: false as const,
        problems: [`A reply to this lead is already recorded (outbox id ${record.id}). Nothing was recorded.`],
      };
    }
    return {
      accepted: true as const,
      status: record.status,
      id: record.id,
      to: record.to,
      recordedAt: record.recordedAt,
    };
  },
});
