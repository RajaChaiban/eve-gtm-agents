import { defineEval } from "eve/evals";
import { peerUrlEnvVar } from "../agent/lib/peers.ts";

// The only router eval that does not stub hand_off. Every other eval proves the
// router picks the right agent and writes the right message; none proves a
// message ever reaches a peer. This one runs the real hand_off (rule check,
// ctx.agent, the reply) against a real call-grader.
//
// It needs call-grader running, so it skips unless you opt in:
// - ROUTER_PEER_URL_CALL_GRADER=http://localhost:<port>/... with call-grader
//   started separately by `eve dev` (see agent/lib/peers.ts), or
// - ROUTER_EVAL_LIVE_PEERS=1 when every workspace member is up, for example
//   under `vercel dev --local` with `eve eval --url`.
// Run it with: eve eval handoff-live
//
// CALL-1005 is a voicemail. call-grader reports it as not gradable after one
// get_call, asks for no approval and writes nothing, so the run is cheap and
// leaves no state behind.
const PEER = "call-grader";
const REQUEST = "Grade CALL-1005 against the rubric and tell me what to coach on.";

export default defineEval({
  description:
    "Live hand-off (opt-in): a real hand_off reaches call-grader, opens its session, and relays its not-gradable verdict.",
  tags: ["route", "integration", "live"],
  async test(t) {
    const configured =
      (process.env[peerUrlEnvVar(PEER)]?.trim() ?? "") !== "" || process.env.ROUTER_EVAL_LIVE_PEERS === "1";
    if (!configured) {
      t.skip(`Set ${peerUrlEnvVar(PEER)} or ROUTER_EVAL_LIVE_PEERS=1 to run against a live ${PEER}.`);
    }

    const turn = await t.send(REQUEST);

    turn.calledTool("hand_off", {
      count: 1,
      input: { agent: PEER, message: /CALL-1005/i },
      output: { delivered: true },
    });
    // The workflow tool opens the peer with ctx.agent, and the parent stream
    // announces the session with child.opened. That event, not t.calledAgent, is
    // the evidence: calledAgent counts calls served by an agent *task* (a
    // subagent the model calls directly), and the peers are declared tool: false
    // and reached only from inside hand_off, so calledAgent would report
    // "never called" even when the hand-off works.
    // A RegExp, not the literal: the event's `name` for a workspace peer has never
    // been observed, and it may carry a prefix.
    turn.event("child.opened", { data: { name: /call-grader/ }, count: 1 });
    // The peer's verdict comes back without its facts rewritten.
    turn.messageIncludes(/voicemail|not gradable|cannot be graded|can't be graded|no prospect/i);
    t.notCalledTool("record_route");
    t.succeeded();
  },
});
