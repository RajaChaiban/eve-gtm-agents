// Shared types for the router. No eve imports, so Node can run the tests directly.

/** The nine peers the router can hand a request to. Each is a folder under agents/. */
export const AGENT_NAMES = [
  "lead-qualifier",
  "account-research",
  "reply-triage",
  "follow-up-drafter",
  "pipeline-analyst",
  "deal-postmortem",
  "crm-hygiene",
  "champion-watcher",
  "call-grader",
] as const;

export type AgentName = (typeof AGENT_NAMES)[number];

/** The router's own folder name. It never routes to itself. */
export const ROUTER_NAME = "router";

/**
 * The four things the router can do with a request.
 * - ROUTE: hand it to one agent. Recorded by hand_off itself, so a hand-off and
 *   its decision are one checked step.
 * - CLARIFY: ask one question.
 * - NEEDS_INPUT: the agent is known, but the user cannot give what it needs.
 * - NO_FIT: no agent handles it.
 */
export const OUTCOMES = ["ROUTE", "CLARIFY", "NEEDS_INPUT", "NO_FIT"] as const;
export type Outcome = (typeof OUTCOMES)[number];

/** The outcomes record_route takes. ROUTE is never recorded there. */
export const RECORDED_OUTCOMES = ["CLARIFY", "NEEDS_INPUT", "NO_FIT"] as const;
export type RecordedOutcome = (typeof RECORDED_OUTCOMES)[number];

/**
 * Something a peer looks up and that code can find in text, in the format the
 * peer documents.
 * - lead_email: the lead's email address (not the seller's own, @harbor.example).
 * - opportunity_id: OPP-1003 (deal-postmortem's get_deal).
 * - reply_id: rpl_004 (reply-triage's label_reply).
 * - call_id: CALL-1001 (call-grader's get_call).
 */
export type InputKind = "lead_email" | "opportunity_id" | "reply_id" | "call_id";

export interface Route {
  agent: AgentName;
  /** One sentence: what the peer handles. Also used as the subagent description. */
  handles: string;
  /** Close neighbours and requests it refuses. */
  notFor: string;
  /** Two or three requests that belong here, each one the peer can act on as written. */
  examples: readonly string[];
  /** Lower-case words and phrases the keyword matcher looks for. Advisory only. */
  signals: readonly string[];
  /** Inputs the hand-off message must contain. Binding. */
  requires: readonly InputKind[];
  /** Inputs the peer uses when given but can do without. */
  alsoReads: readonly InputKind[];
}

export interface RouteMatch {
  agent: AgentName;
  /** Number of distinct signals (and record ids) found in the request. */
  score: number;
  matchedSignals: string[];
}

/** What the keyword matcher alone makes of a request. The model may overrule it. */
export type KeywordVerdict = "single" | "ambiguous" | "none";

/** What code found in a text. Each list is in order of first appearance, without repeats. */
export interface DetectedInputs {
  /** Addresses outside Harbor's own domain, lower-cased. */
  leadEmails: string[];
  /** Harbor's own addresses: the seller, never the lead. */
  sellerEmails: string[];
  callIds: string[];
  opportunityIds: string[];
  replyIds: string[];
}

export interface RoutingDecision {
  outcome: RecordedOutcome;
  agent: string | null;
  question: string | null;
}

export type Check =
  | { ok: true }
  | { ok: false; problem: string; missingInputs: InputKind[] };
