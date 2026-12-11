import { defineTool } from "eve/tools";
import { always } from "eve/tools/approval";
import { z } from "zod";
import { briefSchema, domainSchema } from "../lib/schemas.ts";
import { getCrmNotes } from "../lib/crm.ts";
import { getResearchProvider } from "../lib/providers.ts";
import { approvalPrompt, prepareNote } from "../lib/rules.ts";

const inputSchema = z.object({ domain: domainSchema, brief: briefSchema });

const askAPerson = always();

/** Look the account up again and re-check the brief. Nothing here trusts submit_brief's earlier answer. */
async function check({ domain, brief }: z.infer<typeof inputSchema>) {
  return prepareNote(domain, brief, await getResearchProvider().getDossier(domain));
}

export default defineTool({
  description:
    "Save a brief as a note on the account in the CRM. Pass the same domain and brief that " +
    "submit_brief accepted. Code checks the brief again first: a brief that fails is refused with " +
    "the reasons and no person is asked, so fix it and call again. A brief that passes waits for a " +
    "person, who reads the whole brief and approves or denies it.",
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
      const result = await check(input.data);
      if (result.ok) return askAPerson(ctx);
      return {
        type: "denied",
        reason: `Refused by the brief rules in code, not by a person. ${result.problems.join(" ")}`,
      };
    },
    prompt: ({ input }) => approvalPrompt(input.domain, input.brief),
  },
  async execute(input, ctx) {
    // Checked again here: execute must be safe even if the approval setup changes.
    const result = await check(input);
    if (!result.ok) {
      return { saved: false as const, problems: result.problems, unknownSourceIds: result.unknownSourceIds };
    }
    // callId is unique to a call only within its session and the notes file is
    // shared by all sessions, so the id carries both. A replayed step cannot
    // record the note twice.
    const { outcome, record } = await getCrmNotes().append(`${ctx.session.id}:${ctx.callId}`, result.note);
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
    };
  },
});
