import { defineTool } from "eve/tools";
import { always } from "eve/tools/approval";
import { z } from "zod";
import {
  buildQualificationNote,
  checkCrmLog,
  crmLogApprovalPrompt,
  getCrmLog,
  outcomeForError,
  type CrmLogCheck,
  type NoteInput,
} from "../lib/crm-log.ts";
import { toToolError } from "../lib/data-errors.ts";
import { checkLead } from "../lib/lead-check.ts";
import { TEXT_LIMITS } from "../lib/limits.ts";
import { getLeadDataProvider } from "../lib/providers.ts";
import { leadFormSchema } from "../lib/schemas.ts";
import { CATEGORIES } from "../lib/types.ts";

// Reasons before the category, as in record_qualification.
const inputSchema = z.object({
  leadId: z.string().min(1).describe("The leadId that enrich_lead returned."),
  lead: leadFormSchema.describe("The same form fields you gave enrich_lead, unchanged."),
  reasons: z
    .array(z.string().min(1).max(TEXT_LIMITS.reason))
    .min(1)
    .max(5)
    .describe("The reasons record_qualification accepted."),
  category: z.enum(CATEGORIES).describe("The category record_qualification accepted."),
});

const askAPerson = always();

/** The audit log is shared by all sessions, so the id carries the session and the call. */
function logId(ctx: { session: { id: string }; callId: string }): string {
  return `${ctx.session.id}:${ctx.callId}`;
}

/** Re-load the lead, re-run the rules and read the audit log. Nothing here trusts an earlier call. */
async function check(input: NoteInput, id: string): Promise<CrmLogCheck> {
  const provider = getLeadDataProvider();
  const [lead, latest] = await Promise.all([checkLead(provider, input.lead), getCrmLog().latestForLead(input.leadId)]);
  return checkCrmLog(input, { connected: provider.crm !== null, check: lead, latest, id });
}

export default defineTool({
  description:
    "Save the qualification note on the lead's CRM record (its contact, else its one matching account). " +
    "Call it only when enrich_lead said crm.connected: true, once, after record_qualification accepted " +
    "the category, with the same leadId, form, reasons and category. Code builds the note and checks every " +
    "call before a person sees it: the rules must allow the category, the lead must have a CRM record, and " +
    "a lead gets one note. A call that fails a check is refused with the reasons and no person is asked. " +
    "A call that passes waits for a person, who reads the whole note.",
  inputSchema,
  // A CRM write is an outward action. The policy refuses, without a person, a
  // call that execute would refuse anyway; every other call pauses: always().
  approval: {
    request: async (ctx) => {
      // eve may call a policy without usable input. Then keep the gate; execute checks again.
      const input = inputSchema.safeParse(ctx.toolInput);
      if (!input.success) return askAPerson(ctx);
      let result: CrmLogCheck;
      try {
        result = await check(input.data, logId(ctx));
      } catch {
        // Could not read the audit log: keep the gate, execute checks again.
        return askAPerson(ctx);
      }
      if (result.ok) return askAPerson(ctx);
      return {
        type: "denied",
        reason: `Refused by Harbor's rules in code, not by a person. ${result.problems.join(" ")}`,
      };
    },
    prompt: ({ input }) => crmLogApprovalPrompt(input.lead.email, buildQualificationNote(input)),
  },
  async execute(input, ctx) {
    // Checked again here: execute must be safe even if the approval setup changes.
    const id = logId(ctx);
    const result = await check(input, id);
    if (!result.ok) return { accepted: false as const, problems: result.problems };
    if (result.alreadyDone) {
      return { accepted: true as const, target: result.alreadyDone.target, noteId: result.alreadyDone.noteId ?? null };
    }

    const crm = getLeadDataProvider().crm;
    if (crm === null) return { accepted: false as const, problems: ["No CRM is connected. Nothing was saved."] };
    const log = getCrmLog();
    // Reserve first: a pending record means "a write may be in flight", so a
    // second call for the same lead is refused even if both were approved.
    const reserved = await log.reserve(id, input.leadId, result.target);
    if (reserved.action === "refuse") return { accepted: false as const, problems: [reserved.reason] };
    if (reserved.action === "already_done") {
      return { accepted: true as const, target: reserved.record.target, noteId: reserved.record.noteId ?? null };
    }

    let noteId: string;
    try {
      ({ id: noteId } = await crm.createNote({ target: result.target, title: result.note.title, body: result.note.body }));
    } catch (error) {
      const toolError = toToolError(error, "crm");
      const status = outcomeForError(toolError.code);
      await log.finish({ id, leadId: input.leadId, status, target: result.target, errorCode: toolError.code });
      return {
        accepted: false as const,
        problems: [
          toolError.message,
          status === "unknown"
            ? "The note may or may not have reached the CRM. Do not retry; ask a person to check the CRM record."
            : toolError.whatToDo,
        ],
      };
    }
    // If this write fails the record stays "pending", which blocks a second note: safe.
    await log.finish({ id, leadId: input.leadId, status: "done", target: result.target, noteId });
    return { accepted: true as const, target: result.target, noteId };
  },
});
