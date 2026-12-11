import { defineAgent } from "eve";
import { defineDynamic } from "eve/models";

export default defineAgent({
  // Runs on the AI Gateway of whoever runs it: their Vercel login, or their
  // AI_GATEWAY_API_KEY. GTM_AGENT_MODEL picks any Gateway model id; the
  // default is a low-cost Claude model.
  model: defineDynamic(() => process.env.GTM_AGENT_MODEL ?? "anthropic/claude-haiku-5.5"),
  reasoning: "low",
  // Turn off eve's default tools (bash, file tools, web_fetch, web_search, agent).
  // The router only matches, records a routing decision and hands off; the nine
  // peers in agent/subagents/ are reached through the hand_off tool.
  defaultTools: false,
});
