import { defineWorkspaceAgent } from "eve/experimental/workspace";
import { peerDefinition } from "../lib/peers.ts";

// Workspace peer agents/reply-triage, reachable only through the hand_off tool.
export default defineWorkspaceAgent(peerDefinition("reply-triage"));
