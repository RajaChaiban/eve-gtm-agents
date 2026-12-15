import { selectedProvider } from "@gtm/crm";
import { defineTool } from "eve/tools";
import { always } from "eve/tools/approval";
import { z } from "zod";
import { getOutbox } from "../lib/outbox.ts";
import { getThreadProvider } from "../lib/providers.ts";
import { LIMITS } from "../lib/rules.ts";
import { checkBeforeApproval, recordApprovedSend } from "../lib/send.ts";
import { approvalPrompt } from "../lib/send-rules.ts";

const inputSchema = z.object({
  to: z.email().max(LIMITS.maxEmailChars).describe("The lead's email address."),
  followUpNumber: z.number().int().min(1).max(LIMITS.maxFollowUps).describe("The followUpNumber check_draft returned."),
  subject: z.string().min(1).max(LIMITS.maxSubjectChars),
  // checkDraft applies the exact word and character limits; this cap only stops oversized input.
  body: z.string().min(1).max(LIMITS.maxBodyChars * 2).describe("Plain-text email body, ready to send."),
});

const askAPerson = always();

export default defineTool({
  description:
    "Send the follow-up email to the lead. Call it once, with the to, followUpNumber, subject and " +
    "body that check_draft accepted. Code checks every call before a person sees it: the " +
    "eligibility rules (including emails already sent), the draft checks and the per-session " +
    "limit. A call that fails is refused with the reasons and no person is asked. A call that " +
    "passes waits for a person, who reads the whole email and approves or denies it.",
  inputSchema,
  // The only outward action this agent has. The policy applies the rules in code
  // first and denies a call that breaks one, so a person is never asked to approve
  // it. Every call that passes pauses for a person: always().
  approval: {
    request: async (ctx) => {
      // eve may call a policy without usable input. Then keep the gate; execute checks again.
      const input = inputSchema.safeParse(ctx.toolInput);
      if (!input.success) return askAPerson(ctx);
      let result;
      try {
        result = await checkBeforeApproval(input.data, ctx.session.id, getThreadProvider(), getOutbox());
      } catch {
        return { type: "denied", reason: "Refused by code: the lead record or the outbox could not be read." };
      }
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
      }) +
      // Approving also approves the CRM write, so the approver is told about it.
      (selectedProvider() === "fixture" ? "" : `\n\nOn approval this email is also logged as a note on the lead's ${selectedProvider()} contact.`),
  },
  async execute(input, ctx) {
    // Checked again inside recordApprovedSend: execute must be safe even if the approval
    // setup changes, and the record may have changed while the call waited for a person.
    // callId is unique within a session and the outbox is shared by all sessions, so the
    // outbox id carries both. A replayed step cannot record (or log to the CRM) twice.
    try {
      return await recordApprovedSend(
        input,
        { sessionId: ctx.session.id, callId: ctx.callId },
        getThreadProvider(),
        getOutbox(),
      );
    } catch {
      return { sent: false as const, problems: ["The outbox could not be read or written. Nothing was recorded."] };
    }
  },
});
