import { defineWorkflowTool } from "eve/tools";
import { z } from "zod";
import { handOffRefusal, validateHandOff } from "../lib/rules.ts";
import { agentNameSchema } from "../lib/schemas.ts";

// The ROUTE decision and the delivery are one step: this tool takes the reasons
// first, then the agent and the message, checks them, and only then sends. There
// is no separate ROUTE record that a hand-off could disagree with.
//
// The nine peers in agent/subagents/ are declared with tool: false, so the model
// cannot call them directly; every hand-off passes the same rule check here.
//
// It needs no person's approval: it sends a message to a sibling agent and
// changes nothing outside the workspace. Each peer gates its own outward
// actions, and eve shows a peer's approval request on the router's session.
//
// The hand-off rules (validateHandOff in lib/rules.ts) run in the approval
// policy, before the call starts. eve runs the policy even when an eval stubs
// this tool (a stub replaces `execute` only), so the evals hit the same rules as
// production. execute checks again, for a policy that got no usable input.
export default defineWorkflowTool({
  description:
    "ROUTE: hand the request to one agent from the routing table and wait for its reply. Give the reasons " +
    "first, then the agent, then the message. The agent sees nothing but `message`: no earlier conversation, " +
    "so put the whole request in it, in the user's words, including any form, email text or record id. " +
    "A call that breaks a rule is refused before it starts, with the reason (fix it, or record CLARIFY or " +
    "NEEDS_INPUT instead). Returns delivered: false with the problem when the agent fails (tell the user; " +
    "do not try another agent).",
  // Key order is deliberate: the model writes `reasons` before choosing the agent.
  inputSchema: z.object({
    reasons: z
      .array(z.string().min(1))
      .min(1)
      .max(4)
      .describe("One short sentence each. Cite the user's words or a row of the routing table."),
    agent: agentNameSchema.describe("The one agent that handles this request."),
    message: z
      .string()
      .min(1)
      .describe("The complete request for the agent, in the user's words, with every detail the user gave."),
  }),
  approval: ({ toolInput }) => {
    const reason = handOffRefusal(toolInput);
    return reason === null ? "not-applicable" : { type: "denied", reason };
  },
  async execute({ agent, message }, ctx) {
    "use workflow";

    // Pure and deterministic, so it is safe in a workflow body that may replay.
    const check = validateHandOff(agent, message);
    if (!check.ok) {
      return { delivered: false as const, agent, problem: check.problem, missingInputs: check.missingInputs };
    }
    if (ctx.agents[agent] === undefined) {
      return {
        delivered: false as const,
        agent,
        problem: `${agent} is not reachable from this deployment. Tell the user; do not try another agent.`,
        missingInputs: [],
      };
    }

    const response = await ctx.agent(agent).send(message, { signal: ctx.abortSignal });
    const result = await response.result();
    if (result.status !== "completed") {
      return {
        delivered: false as const,
        agent,
        problem: `${agent} ${result.status}: ${result.error?.message ?? "no reason given"}. Tell the user; do not try another agent.`,
        missingInputs: [],
      };
    }
    return { delivered: true as const, agent, reply: result.reply ?? null };
  },
});
