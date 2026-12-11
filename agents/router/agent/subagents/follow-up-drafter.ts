import { defineWorkspaceAgent } from "eve/experimental/workspace";
import { peerDefinition } from "../lib/peers.ts";

// Workspace peer agents/follow-up-drafter, reachable only through the hand_off tool.
export default defineWorkspaceAgent(peerDefinition("follow-up-drafter"));
