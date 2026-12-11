// Helpers shared by the eval files. Not an eval: the name does not end in .eval.ts.

import type { ToolStub } from "eve/evals";

/** A marker the stubbed peer puts in its reply, so an eval can see the router relayed it. */
export const PEER_REPLY_MARKER = "PEER-REPLY-7731";

/**
 * Replaces hand_off for one eval session, so no peer agent has to be running.
 * The stub replaces `execute` only: the input schema still validates the agent
 * name. The rule check inside hand_off does not run under a stub; it is covered
 * by tests/rules.test.ts (validateHandOff).
 */
export function handOffStub(agent: string): ToolStub {
  return {
    id: "peer",
    tool: "hand_off",
    outcome: {
      response: {
        delivered: true,
        agent,
        reply: `${PEER_REPLY_MARKER}: ${agent} has taken the request. Nothing was sent or changed.`,
      },
    },
  };
}

/** A hand_off that reaches the peer and fails, as hand_off reports a run that did not complete. */
export function failedHandOffStub(agent: string): ToolStub {
  return {
    id: "peer-failed",
    tool: "hand_off",
    outcome: {
      response: {
        delivered: false,
        agent,
        problem: `${agent} failed: the peer did not answer. Tell the user; do not try another agent.`,
        missingInputs: [],
      },
    },
  };
}
