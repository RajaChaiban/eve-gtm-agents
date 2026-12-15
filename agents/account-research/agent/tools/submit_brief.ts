import { defineTool } from "eve/tools";
import { z } from "zod";
import { toToolError } from "../lib/errors.ts";
import { briefSchema, domainSchema } from "../lib/schemas.ts";
import { getResearchProvider } from "../lib/providers.ts";
import type { Dossier } from "../lib/types.ts";
import { evaluateFit, formatNote, isSetAside, validateBrief } from "../lib/rules.ts";

export default defineTool({
  description:
    "Check the finished brief. Every claim is one sentence on one line and cites source ids from " +
    "gather_sources for this account, in sourceIds only: no brackets and no source id, in any form, in " +
    "the text of a claim or question. The tool refuses " +
    "a brief that cites any other id or a source code set aside, breaks a limit, repeats a claim, or picks a fit level the " +
    "rules do not allow. If it returns accepted: false, fix the listed problems and call it again. " +
    "`note` is the text that would be saved; code adds the stale-source marks and the caveats. " +
    "This tool saves nothing.",
  // Key order is deliberate: the brief's evidence sections come before `fit`
  // (see briefSchema), so the fit level is decided last.
  inputSchema: z.object({ domain: domainSchema, brief: briefSchema }),
  async execute({ domain, brief }) {
    let dossier: Dossier | null;
    try {
      dossier = await getResearchProvider().getDossier(domain);
    } catch (error) {
      return { accepted: false as const, problems: [], error: toToolError(error) };
    }
    if (dossier === null) {
      return { accepted: false as const, problems: [`No account with the domain ${domain}. Call find_account.`] };
    }
    const check = validateBrief(brief, dossier);
    if (!check.ok) {
      return {
        accepted: false as const,
        problems: check.problems,
        unknownSourceIds: check.unknownSourceIds,
        allowedSourceIds: dossier.sources.filter((source) => !isSetAside(source)).map((source) => source.id),
        allowedFits: evaluateFit(dossier).allowedFits,
      };
    }
    return {
      accepted: true as const,
      fit: brief.fit,
      citedSourceIds: check.citedSourceIds,
      warnings: check.warnings,
      wordCount: check.wordCount,
      note: formatNote(brief, dossier),
      nextStep:
        "Unless the rep asked not to save it, call save_crm_note once with the same domain and the same brief. " +
        "A person approves it before it is saved.",
    };
  },
});
