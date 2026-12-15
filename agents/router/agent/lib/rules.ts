// Routing rules that a spreadsheet formula could check.
// Pure functions only: no I/O, no model, no eve imports. Tested in tests/rules.test.ts.
//
// Two kinds of rule live here:
// - Advisory: matchRoutes() and keywordVerdict() count signal words and record ids.
//   They give the model a starting point and are never used to refuse a decision.
// - Binding: validateDecision() and validateHandOff() refuse a decision that names
//   an unknown agent, lacks an input the peer looks up, or does not end in one question.

import { INPUT_LABELS, ROUTES, findRoute } from "./routes.ts";
import { ROUTER_NAME } from "./types.ts";
import type {
  Check,
  DetectedInputs,
  InputKind,
  KeywordVerdict,
  RecordedOutcome,
  Route,
  RouteMatch,
  RoutingDecision,
} from "./types.ts";

export const LIMITS = {
  /** A hand-off shorter than this cannot carry a whole task. */
  minMessageChars: 20,
  /**
   * Room for the largest thing a user pastes for a peer: a long email thread or
   * a form, or a full call transcript next to its call id. A request larger than
   * this is not one task.
   */
  maxMessageChars: 50_000,
  maxQuestionChars: 240,
  /** A clarifying question shorter than this cannot name the options or the missing item. */
  minQuestionChars: 10,
  /** The top match must lead the runner-up by this many signals to count as "single". */
  clearLead: 2,
} as const;

/** Harbor's own mail domain. An address here is the seller's, never the lead's. */
export const SELLER_DOMAIN = "harbor.example";

export function normalize(text: string): string {
  return text.toLowerCase().replace(/\s+/g, " ").trim();
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * True when `signal` appears in `text` as whole words. A hyphen joins words, so
 * "grade" does not match "upgrade" or "enterprise-grade".
 */
export function hasSignal(text: string, signal: string): boolean {
  const pattern = new RegExp(`(?<![a-z0-9-])${escapeRegExp(normalize(signal))}(?![a-z0-9-])`);
  return pattern.test(normalize(text));
}

function unique(values: string[]): string[] {
  return [...new Set(values)];
}

function findAll(text: string, pattern: RegExp): string[] {
  return [...text.matchAll(pattern)].map((match) => match[0]);
}

// Letters in any script, so "zoë.müller@grünwald.example" counts. The top-level
// domain has at least two letters, so "a@b.c" does not.
const EMAIL_PATTERN = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.\p{L}{2,}/gu;
// The formats the peers document: call-grader's get_call, deal-postmortem's
// get_deal, reply-triage's label_reply. Nothing looser: "call 30 minutes ago",
// "call #88" and "DEAL-2291" are not ids any peer can look up.
const CALL_ID_PATTERN = /\bcall-\d{3,}\b/gi;
const OPPORTUNITY_ID_PATTERN = /\bopp-\d{3,}\b/gi;
const REPLY_ID_PATTERN = /\brpl_\d{3,}\b/gi;

function isSellerAddress(address: string): boolean {
  const domain = address.slice(address.lastIndexOf("@") + 1);
  return domain === SELLER_DOMAIN || domain.endsWith(`.${SELLER_DOMAIN}`);
}

export function detectInputs(text: string): DetectedInputs {
  const emails = unique(findAll(text, EMAIL_PATTERN).map((address) => address.toLowerCase()));
  return {
    leadEmails: emails.filter((address) => !isSellerAddress(address)),
    sellerEmails: emails.filter(isSellerAddress),
    callIds: unique(findAll(text, CALL_ID_PATTERN).map((id) => id.toUpperCase())),
    opportunityIds: unique(findAll(text, OPPORTUNITY_ID_PATTERN).map((id) => id.toUpperCase())),
    replyIds: unique(findAll(text, REPLY_ID_PATTERN).map((id) => id.toLowerCase())),
  };
}

/** What `detected` holds for one input kind. */
function found(detected: DetectedInputs, kind: InputKind): string[] {
  switch (kind) {
    case "lead_email":
      return detected.leadEmails;
    case "opportunity_id":
      return detected.opportunityIds;
    case "reply_id":
      return detected.replyIds;
    case "call_id":
      return detected.callIds;
  }
}

/** Routes whose signals or record ids appear in the request, best first. Ties keep table order. */
export function matchRoutes(request: string): RouteMatch[] {
  const detected = detectInputs(request);
  const matches: RouteMatch[] = [];
  for (const route of ROUTES) {
    // A record id points at the one peer that looks it up. An email address
    // belongs to two peers, so it is not counted for either.
    const ids = [...route.requires, ...route.alsoReads]
      .filter((kind) => kind !== "lead_email")
      .flatMap((kind) => found(detected, kind));
    const matchedSignals = [...route.signals.filter((signal) => hasSignal(request, signal)), ...ids];
    if (matchedSignals.length > 0) {
      matches.push({ agent: route.agent, score: matchedSignals.length, matchedSignals });
    }
  }
  return matches.sort((a, b) => b.score - a.score);
}

/** What the keyword count alone says. Expects matches sorted best first. */
export function keywordVerdict(matches: readonly RouteMatch[]): KeywordVerdict {
  const [top, second] = matches;
  if (top === undefined) return "none";
  if (second === undefined) return "single";
  return top.score - second.score >= LIMITS.clearLead ? "single" : "ambiguous";
}

/** Required inputs for `agent` that `text` does not contain. Unknown agents need nothing. */
export function missingInputs(agent: string, text: string): InputKind[] {
  const route = findRoute(agent);
  if (route === null) return [];
  const detected = detectInputs(text);
  return route.requires.filter((kind) => found(detected, kind).length === 0);
}

const QUOTED_SPANS = [
  /"[^"]*"/g,
  /“[^”]*”/g,
  /‘[^’]*’/g,
  // A single-quoted span opens after a space or bracket and closes before
  // punctuation or a space, so the apostrophes in "don't" and "call's" are left alone.
  /(?<=^|[\s(])'[^']*'(?=[\s.,;:!?)]|$)/g,
];
const URL_PATTERN = /\bhttps?:\/\/\S+/gi;

/** Question marks outside quoted text and URLs, full-width "？" included. */
export function countQuestionMarks(text: string): number {
  let stripped = text.replace(URL_PATTERN, "");
  for (const pattern of QUOTED_SPANS) stripped = stripped.replace(pattern, "");
  return (stripped.match(/[?？]/g) ?? []).length;
}

/**
 * The shape of one clarifying question: it ends with a question mark, has no
 * other question mark outside quotes and URLs, has letters, and is 10 to 240
 * characters. Code cannot tell whether a sentence asks two things joined by "and".
 */
export function isSingleQuestion(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed.length < LIMITS.minQuestionChars || trimmed.length > LIMITS.maxQuestionChars) return false;
  if (!/\p{L}/u.test(trimmed)) return false;
  return /[?？]$/.test(trimmed) && countQuestionMarks(trimmed) === 1;
}

function fail(problem: string, missing: InputKind[] = []): Check {
  return { ok: false, problem, missingInputs: missing };
}

function isBlank(value: string | null): boolean {
  return value === null || value.trim().length === 0;
}

function describeMissing(missing: readonly InputKind[]): string {
  return missing.map((kind) => INPUT_LABELS[kind]).join(" and ");
}

/** The agent exists and is not the router. Returns the route, or a failed check. */
function knownRoute(agent: string): Route | Check {
  if (agent === ROUTER_NAME) return fail("The router cannot route to itself.");
  const route = findRoute(agent);
  if (route === null) {
    return fail(`"${agent}" is not in the routing table. Use one of: ${ROUTES.map((r) => r.agent).join(", ")}.`);
  }
  return route;
}

function isCheck(value: Route | Check): value is Check {
  return "ok" in value;
}

/**
 * Checks a CLARIFY, NEEDS_INPUT or NO_FIT decision against the fixed rules.
 * `request` is the user's request as the router has it, including any answer to
 * an earlier clarifying question. ROUTE is not recorded here: hand_off checks it.
 */
export function validateDecision(decision: RoutingDecision, request: string): Check {
  const { outcome, agent, question } = decision;
  if (outcome === "NEEDS_INPUT") {
    if (agent === null || isBlank(agent)) return fail("NEEDS_INPUT names the agent that fits.");
    if (!isBlank(question)) return fail("NEEDS_INPUT takes no question. To ask the user something, use CLARIFY.");
    const route = knownRoute(agent);
    if (isCheck(route)) return route;
    const missing = missingInputs(agent, request);
    if (missing.length === 0) {
      return fail(
        `Nothing ${agent} requires is missing from the request, so NEEDS_INPUT does not apply. ` +
          "If it is the right agent, call hand_off.",
      );
    }
    return { ok: true };
  }
  if (!isBlank(agent)) return fail(`${outcome} takes no agent. Set agent to null.`);
  if (outcome === "CLARIFY") {
    if (question === null || !isSingleQuestion(question)) {
      return fail(
        `CLARIFY needs one question: it ends with "?", has no other "?" outside quotes, ` +
          `and is ${LIMITS.minQuestionChars} to ${LIMITS.maxQuestionChars} characters.`,
      );
    }
    return { ok: true };
  }
  if (!isBlank(question)) return fail("NO_FIT takes no question. Set question to null.");
  return { ok: true };
}

/**
 * Checks a hand-off just before it is sent. The peer never sees the router's
 * conversation, so the message itself must carry everything the peer looks up.
 */
export function validateHandOff(agent: string, message: string): Check {
  const length = message.trim().length;
  if (length < LIMITS.minMessageChars) {
    return fail(
      `The message is ${length} characters. The peer sees only this message, so include the whole request ` +
        `(at least ${LIMITS.minMessageChars} characters).`,
    );
  }
  if (length > LIMITS.maxMessageChars) {
    return fail(
      `The message is ${length} characters; the limit is ${LIMITS.maxMessageChars}. Do not shorten or summarise ` +
        "what the user pasted. Ask the user for the record id the agent can look up instead (such as CALL-1001, " +
        "OPP-1003 or rpl_004), or to send one task at a time.",
    );
  }
  const route = knownRoute(agent);
  if (isCheck(route)) return route;
  const missing = missingInputs(agent, message);
  if (missing.length > 0) {
    return fail(
      `${agent} cannot start without ${describeMissing(missing)}, and the message does not contain it. ` +
        "Ask the user for it (record_route with CLARIFY) instead of guessing. If they have already said they " +
        "cannot give it, record NEEDS_INPUT for this agent.",
      missing,
    );
  }
  return { ok: true };
}

/**
 * The reason to refuse a hand_off call before it starts, or null to let it run.
 * Used by hand_off's approval policy, which eve runs even when an eval stubs the
 * tool. Input that is missing or not shaped like a hand-off returns null: the
 * input schema and execute deal with it.
 */
export function handOffRefusal(input: unknown): string | null {
  if (typeof input !== "object" || input === null) return null;
  const { agent, message } = input as { agent?: unknown; message?: unknown };
  if (typeof agent !== "string" || typeof message !== "string") return null;
  const check = validateHandOff(agent, message);
  if (check.ok) return null;
  return `Refused by the router's rules in code; nothing was sent. ${check.problem}`;
}

/** What the router does after record_route accepts each outcome. */
export const NEXT_STEP: Record<RecordedOutcome, string> = {
  CLARIFY: "Ask the user your one question and stop. Do not call hand_off in this turn.",
  NEEDS_INPUT:
    "Tell the user which agent handles this and exactly what it needs before it can start (see `needs`), " +
    "then stop. Do not call hand_off in this turn.",
  NO_FIT: "Tell the user plainly that none of the agents handles this, and name what the team's agents do cover.",
};

/** The labels of the inputs `agent` lacks in `request`, for a NEEDS_INPUT reply. */
export function neededLabels(agent: string, request: string): string[] {
  return missingInputs(agent, request).map((kind) => INPUT_LABELS[kind]);
}
