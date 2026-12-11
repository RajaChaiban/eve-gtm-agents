import { defineInstructions } from "eve/instructions";
import { renderRoutingTable } from "../lib/routes.ts";

// The routing table in the system prompt is rendered from agent/lib/routes.ts
// when the agent is built, so the prompt cannot drift from the table the tools
// and tests use. It is added after agent/instructions.md.
export default defineInstructions({
  content: renderRoutingTable(),
});
