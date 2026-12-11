// Harbor's talk track for a first sales call, as data. Change the rubric, the
// targets or the competitor list here; the prompt and the tools read from this file.
// Every company named here is invented.

import type { Competitor, Criterion } from "./types.ts";

export const RUBRIC: readonly Criterion[] = [
  {
    id: "confirmed_pain",
    title: "Confirmed the pain",
    description:
      "The rep said the prospect's problem back in the prospect's own terms and asked whether that was right. " +
      "Hearing the problem without playing it back is 'partly'.",
    points: 3,
    evidenceFrom: "rep",
  },
  {
    id: "deployment_setup",
    title: "Asked about the current deployment setup",
    description:
      "The rep asked how the prospect deploys today: scripts, pipeline, hosting, who owns it. " +
      "Talking about deployment without asking is 'not met'.",
    points: 2,
    evidenceFrom: "rep",
  },
  {
    id: "quantified_impact",
    title: "Put a number on the impact",
    description:
      "The call produced a number for what the problem costs: minutes per deploy, failures per week, " +
      "hours lost, money. A number the prospect volunteered and the rep ignored is 'partly'.",
    points: 2,
    evidenceFrom: "either",
  },
  {
    id: "customer_story",
    title: "Named a relevant customer story",
    description:
      "The rep named a Harbor customer from the customer-story list and tied it to this prospect's situation. " +
      "A vague 'companies like yours' or a story that does not fit is 'partly' at most.",
    points: 2,
    evidenceFrom: "rep",
    metNeedsCustomer: true,
  },
  {
    id: "decision_process",
    title: "Asked how the decision gets made",
    description:
      "The rep asked who else is involved, who signs off, or what the buying steps are.",
    points: 2,
    evidenceFrom: "rep",
  },
  {
    id: "next_step",
    title: "Agreed a next step with a date",
    description:
      "Both sides agreed what happens next and when, with a weekday or calendar date. " +
      "A next step with no date ('next week sometime', 'I will follow up') is 'partly'.",
    points: 3,
    evidenceFrom: "either",
    metNeedsDate: true,
  },
];

/** Harbor customers a rep may cite, with the situation each story fits. */
export const CUSTOMER_STORIES: readonly { customer: string; fits: string }[] = [
  { customer: "Tallgrass Software", fits: "Home-grown deploy scripts and slow releases." },
  { customer: "Brightwell Analytics", fits: "Many services, one small platform team." },
  { customer: "Copperline Health", fits: "Regulated industry; audit trail and approvals on every release." },
];

/** Competitors to count. All invented. */
export const COMPETITORS: readonly Competitor[] = [
  { name: "Quayside", aliases: ["Quayside"] },
  { name: "Driftline", aliases: ["Driftline", "Drift Line"] },
  { name: "Portico Cloud", aliases: ["Portico Cloud", "Portico"] },
];

/** Talk-track targets for the computed measures. A measure outside its target is flagged. */
export const TARGETS = {
  maxRepTalkShare: 0.6,
  minRepQuestions: 5,
  maxMonologueWords: 120,
} as const;

/** A call needs this much before grading it means anything. */
export const GRADABLE = {
  minTotalWords: 60,
} as const;

/** Evidence quotes must be long enough to be findable and short enough to be a quote. */
export const QUOTE = {
  minWords: 4,
  maxWords: 60,
} as const;

/** Coaching advice length, in words. */
export const ADVICE = {
  minWords: 8,
  maxWords: 60,
} as const;

/** Percent of the maximum needed for each band. */
export const BANDS = {
  strong: 80,
  mixed: 50,
} as const;
