import { defineTool } from "eve/tools";
import { z } from "zod";
import { checkAlertText, checkEmailDraft } from "../lib/draft-rules.ts";
import { getChampionDataProvider } from "../lib/providers.ts";
import { factLine, validateAction } from "../lib/rules.ts";
import { getDecisionLog, getReviewQueue, outreachDecisionProblem } from "../lib/store.ts";
import { findChange } from "../lib/watch.ts";

export default defineTool({
  description:
    "Save the alert, and the email draft if there is one, to the local review queue without " +
    "posting or sending anything. Use it in a scheduled run (mode: scheduled), where nobody can " +
    "approve, or when the person asks you to queue instead of post. One call per change; the " +
    "same limits as post_alert and send_outreach_email apply to the text. An email draft is refused " +
    "unless record_assessment recorded OUTREACH for the change.",
  inputSchema: z.object({
    championId: z.string().min(1).describe("The championId from check_champions."),
    alertText: z.string().min(1).max(1000).describe("Plain-text alert for the account owner."),
    email: z
      .object({
        subject: z.string().min(1).max(120),
        body: z.string().min(1),
      })
      .optional()
      .describe("The outreach draft. Only when the recorded action is OUTREACH (code checks). The recipient is set by the tool."),
  }),
  // No approval: this writes a draft to a local file that only Harbor staff read. Nothing leaves
  // until a person later approves post_alert or send_outreach_email in an interactive session.
  async execute({ championId, alertText, email }) {
    const change = await findChange(getChampionDataProvider(), championId);
    if (!change.ok) return { accepted: false as const, problems: [change.problem] };
    const { report } = change;
    const problems = checkAlertText(alertText);
    if (email !== undefined) {
      const allowed = validateAction("OUTREACH", report);
      if (!allowed.ok) problems.push(`Queue this change without an email. ${allowed.problem}`);
      else {
        // The same decision check as send_outreach_email: a draft queued for a champion the
        // model decided not to email could be sent later by someone reading the queue.
        const decided = outreachDecisionProblem(await getDecisionLog().list(), report.championId, report.changeKey);
        if (decided !== null) problems.push(`Queue this change without an email. ${decided}`);
      }
      problems.push(...checkEmailDraft(email.subject, email.body));
    }
    if (problems.length > 0) return { accepted: false as const, problems };

    const { outcome, item } = await getReviewQueue().add({
      id: report.changeKey,
      championId: report.championId,
      changeKey: report.changeKey,
      facts: factLine(report),
      alertText,
      email: email === undefined ? null : { to: report.current.workEmail!.trim().toLowerCase(), ...email },
    });
    if (outcome === "conflict") {
      return {
        accepted: false as const,
        problems: [
          `A different draft for this change was queued at ${item.queuedAt} and was kept; nothing was ` +
            "changed. Post the revised text through post_alert instead, or leave the queued draft.",
        ],
      };
    }
    return { accepted: true as const, alreadyQueued: outcome === "already_queued", id: item.id, status: item.status, hasEmail: item.email !== null };
  },
});
