import { defineTool } from "eve/tools";
import { z } from "zod";
import { NEXT_STEP, neededLabels, validateDecision } from "../lib/rules.ts";
import { agentNameSchema } from "../lib/schemas.ts";
import { RECORDED_OUTCOMES } from "../lib/types.ts";

export default defineTool({
  description:
    "Record a request you will not hand off: CLARIFY with one question, NEEDS_INPUT when the agent is clear " +
    "but the user cannot give what it needs, or NO_FIT. Give the reasons first, then the outcome. Returns " +
    "accepted: false with the problem when the decision breaks a rule; fix it and call again. To ROUTE, " +
    "call hand_off instead. This tool contacts no agent.",
  // Key order is deliberate: the model writes `reasons` before `outcome`,
  // so the decision follows from the reasons instead of being justified afterwards.
  inputSchema: z.object({
    request: z
      .string()
      .min(1)
      .describe("The user's request word for word, plus their answer to your clarifying question if there was one."),
    reasons: z
      .array(z.string().min(1))
      .min(1)
      .max(4)
      .describe("One short sentence each. Cite the user's words or a row of the routing table."),
    outcome: z.enum(RECORDED_OUTCOMES).describe("Decide this after the reasons."),
    agent: agentNameSchema.nullable().describe("The agent that fits, for NEEDS_INPUT. null for CLARIFY and NO_FIT."),
    question: z
      .string()
      .nullable()
      .describe("For CLARIFY: the one question you will ask the user. null otherwise."),
  }),
  async execute({ request, reasons, outcome, agent, question }) {
    const check = validateDecision({ outcome, agent, question }, request);
    if (!check.ok) {
      return {
        accepted: false as const,
        problem: check.problem,
        missingInputs: check.missingInputs,
        allowedOutcomes: RECORDED_OUTCOMES,
      };
    }
    const needs = outcome === "NEEDS_INPUT" && agent !== null ? neededLabels(agent, request) : [];
    return { accepted: true as const, outcome, agent, question, needs, reasons, nextStep: NEXT_STEP[outcome] };
  },
});
