import { defineAgent } from "eve";
import { defineDynamic } from "eve/models";

export default defineAgent({
  // Runs on the AI Gateway of whoever runs it: their Vercel login, or their
  // AI_GATEWAY_API_KEY. GTM_AGENT_MODEL picks any Gateway model id; the
  // default is a low-cost Claude model.
  model: defineDynamic(() => process.env.GTM_AGENT_MODEL ?? "anthropic/claude-haiku-5.5"),
  reasoning: "low",
  // Turn off eve's default tools (bash, file tools, web_fetch, web_search, agent).
  // They need no approval and can reach the network; this agent uses only the
  // four tools in agent/tools/, and its research comes from fixture sources.
  defaultTools: false,
});
