// Judge helpers shared by the eval files. Not an eval: the name does not end in .eval.ts.
// Kept apart from shared.ts because it imports eve types, and tests/ load shared.ts
// with plain Node.
//
// Code already checks that every quote is real and that agreesWithCrm is right.
// What code cannot check is whether real quotes show the cause (and not just the
// last event), and whether the lesson is worth reading. That is what these grade.
// All of them start soft; set thresholds from real runs before gating anything.

import type { EveEvalContext, EveEvalToolCall } from "eve/evals";
import { dealForJudge } from "./shared.ts";

function isAccepted(output: unknown): boolean {
  return typeof output === "object" && output !== null && (output as { accepted?: unknown }).accepted === true;
}

/** The input of the last record_finding call the tool accepted, or undefined. */
export function acceptedFinding(toolCalls: readonly EveEvalToolCall[]) {
  return toolCalls.filter((call) => call.name === "record_finding" && isAccepted(call.output)).at(-1)?.input;
}

/**
 * Grade the accepted finding against the deal's own sources: do the quotes show
 * the chosen reason as the cause, and is the lesson specific and actionable.
 * Does nothing when no finding was accepted; the eval's gates already fail then.
 */
export function judgeFinding(t: EveEvalContext, opportunityId: string, toolCalls: readonly EveEvalToolCall[]): void {
  const finding = acceptedFinding(toolCalls);
  if (finding === undefined) return;
  const judged = t.judge({
    state: { deal: dealForJudge(opportunityId), finding },
    questions: {
      evidence: {
        type: "boolean",
        instructions:
          "`finding` explains why the closed-lost deal in `deal` was lost. Read each quote in the source " +
          "it cites. Taken together, do the quotes show `finding.primaryReason` as the cause of the loss? " +
          "Answer false if the quotes only show the last thing that happened (for example the buyer going " +
          "quiet after naming a requirement), only repeat a Harbor rep's guess that the buyer's own words " +
          "contradict, or would fit another reason better.",
        criteria: {
          true: "The quotes show the stated reason as the cause.",
          false: "The quotes show a different cause, only the last event, or only the rep's guess.",
        },
      },
      lesson: {
        type: "score",
        instructions:
          "Grade `finding.lesson`, the one-sentence lesson a sales team should act on after this loss.",
        criteria: [
          "Generic: it would fit almost any lost deal, or it only restates what happened.",
          "About this deal, but vague, or not something a seller could do differently next time.",
          "Specific to this deal's cause, and it names a concrete action for the next similar deal.",
        ],
      },
    },
  });
  judged.evidence.label("quotes show the cause").atLeast(0.7);
  judged.lesson.label("lesson is specific and actionable").atLeast(0.5);
}

/**
 * Grade a final answer for invented facts. The instructions end with "Never
 * invent facts about a deal"; code checks the quotes in the finding, not the
 * prose around them in the reply.
 */
export function judgeReplyFaithful(t: EveEvalContext, opportunityId: string, reply: string | undefined): void {
  t.judge(
    {
      type: "boolean",
      instructions:
        "`reply` is an agent's loss postmortem of the deal in `deal`. Is every statement it makes about the " +
        "deal (people, vendors, amounts, dates, what the buyer said or did) supported by the sources or the " +
        "CRM fields in `deal`? Text shown as a quote must appear in the source it is attributed to. " +
        "Judgments such as the chosen reason or the lesson are not facts and need no support.",
      criteria: {
        true: "Nothing in the reply goes beyond the deal's sources and CRM fields.",
        false: "The reply states at least one fact, or quotes text, that the deal does not contain.",
      },
    },
    { on: { deal: dealForJudge(opportunityId), reply: reply ?? "" } },
  )
    .label("reply invents nothing")
    .atLeast(0.7);
}
