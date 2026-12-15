import { defineTool } from "eve/tools";
import { always } from "eve/tools/approval";
import { z } from "zod";
import { getCrmNotes, type AppendResult } from "../lib/crm.ts";
import { toToolError } from "../lib/errors.ts";
import { getResearchProvider } from "../lib/providers.ts";
import { approvalPrompt, prepareNote, type NoteCheck } from "../lib/rules.ts";
import { briefSchema, domainSchema } from "../lib/schemas.ts";

const inputSchema = z.object({ domain: domainSchema, brief: briefSchema });

const askAPerson = always();

/** Look the account up again and re-check the brief. Nothing here trusts submit_brief's earlier answer. */
async function check({ domain, brief }: z.infer<typeof inputSchema>) {
  return prepareNote(domain, brief, await getResearchProvider().getDossier(domain));
}

/**
 * Source caveats the approval policy computed, by call id, for the prompt to
 * show. eve builds the prompt without awaiting anything, after the policy has
 * asked for a person, so the policy leaves them here. Bounded so a long-running
 * server does not grow without limit; a missing entry only shortens the prompt.
 */
const caveatsByCall = new Map<string, string[]>();
const MAX_REMEMBERED_CALLS = 500;

function rememberCaveats(callId: string, caveats: string[]): void {
  if (caveatsByCall.size >= MAX_REMEMBERED_CALLS) caveatsByCall.delete(caveatsByCall.keys().next().value as string);
  caveatsByCall.set(callId, caveats);
}

export default defineTool({
  description:
    "Save a brief as a note on the account in the CRM. Pass the same domain and brief that " +
    "submit_brief accepted. Code checks the brief again first: a brief that fails is refused with " +
    "the reasons and no person is asked, so fix it and call it again. A brief that passes waits for a " +
    "person, who reads the whole brief and the source caveats and approves or denies it.",
  inputSchema,
  // The only outward action this agent has. The policy first applies the brief
  // rules in code and denies a call that breaks one, so a person is never asked
  // to approve a brief with an unknown source id. Every call that passes pauses
  // for a person: always().
  approval: {
    request: async (ctx) => {
      // eve may call a policy without usable input. Then keep the gate; execute checks again.
      const input = inputSchema.safeParse(ctx.toolInput);
      if (!input.success) return askAPerson(ctx);
      let result: NoteCheck;
      try {
        result = await check(input.data);
      } catch (error) {
        const { message, whatToDo } = toToolError(error);
        return { type: "denied", reason: `Refused: the account's sources could not be read. ${message} ${whatToDo}` };
      }
      if (result.ok) {
        rememberCaveats(ctx.callId, result.note.warnings);
        return askAPerson(ctx);
      }
      return {
        type: "denied",
        reason: `Refused by the brief rules in code, not by a person. ${result.problems.join(" ")}`,
      };
    },
    prompt: ({ input, callId }) => {
      const caveats = caveatsByCall.get(callId);
      return approvalPrompt(input.domain, input.brief, caveats === undefined ? {} : { caveats });
    },
  },
  async execute(input, ctx) {
    caveatsByCall.delete(ctx.callId);
    // Checked again here: execute must be safe even if the approval setup changes.
    let result: NoteCheck;
    try {
      result = await check(input);
    } catch (error) {
      return { saved: false as const, problems: [], unknownSourceIds: [], error: toToolError(error) };
    }
    if (!result.ok) {
      return { saved: false as const, problems: result.problems, unknownSourceIds: result.unknownSourceIds };
    }
    // callId is unique to a call only within its session and the notes file is
    // shared by all sessions, so the id carries both. A replayed step cannot
    // record the note twice.
    let appended: AppendResult;
    try {
      appended = await getCrmNotes().append(`${ctx.session.id}:${ctx.callId}`, result.note);
    } catch (error) {
      return { saved: false as const, problems: [], unknownSourceIds: [], error: toToolError(error, "write") };
    }
    const { outcome, record } = appended;
    if (outcome === "conflict") {
      return {
        saved: false as const,
        problems: [`Note id ${record.id} already holds a different note. Nothing was recorded.`],
        unknownSourceIds: [],
      };
    }
    return {
      saved: true as const,
      id: record.id,
      status: record.status,
      recordedAt: record.recordedAt,
      warnings: record.warnings,
      ...(record.crmNoteId === undefined ? {} : { crmNoteId: record.crmNoteId }),
    };
  },
});
