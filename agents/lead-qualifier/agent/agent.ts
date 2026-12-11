import { defineAgent } from "eve";
import { defineDynamic } from "eve/models";

export default defineAgent({
  // Runs on the AI Gateway of whoever runs it: their Vercel login, or their
  // AI_GATEWAY_API_KEY. GTM_AGENT_MODEL picks any Gateway model id; the
  // default is a low-cost Claude model.
  model: defineDynamic(() => process.env.GTM_AGENT_MODEL ?? "anthropic/claude-haiku-5.5"),
  reasoning: "low",
  // Turn off eve's optional default tools (the list is in eve's docs,
  // concepts/built-in-tools.md). They need no approval and some reach the
  // network. What remains: the four tools in agent/tools/, plus eve__skill,
  // the catalog tool eve adds to load the reply-email skill. defaultTools
  // does not remove catalog tools.
  defaultTools: false,
});
