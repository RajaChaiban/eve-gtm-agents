// The routing table. One row per peer agent in this workspace.
//
// Everything that needs to know "who handles what" reads this file:
// - agent/instructions/routing-table.ts renders it into the system prompt,
// - agent/subagents/*.ts use `handles` and `notFor` as each peer's description,
// - the tools validate agent names and required inputs against it,
// - tests/routes.test.ts checks every row has a folder under agents/, and checks
//   the rows against each peer's own tools and fixtures.
//
// Each row was written from the peer's instructions.md and the input schema of
// the first tool it calls, not from its brief. If a peer changes what it takes,
// change the row; the tests in "routing table against the peers as built" fail
// until you do.
//
// To add a peer: add its name to AGENT_NAMES in types.ts, add a row here, and
// add agent/subagents/<name>.ts. The tests fail until all three agree.

import type { AgentName, InputKind, Route } from "./types.ts";

export const ROUTES: readonly Route[] = [
  {
    agent: "lead-qualifier",
    handles:
      "Qualifies one inbound contact-sales form submission (QUALIFIED, FOLLOW_UP, SUPPORT or NOT_SALES) and drafts the reply.",
    notFor: "Replies to outbound email (reply-triage) or research with no form submission (account-research).",
    examples: [
      "Contact-sales form came in. Name: Wren Atallah. Email: wren.atallah@quayside.example. Role: CTO. Message: 'We want preview links for every branch.'",
      "Should I qualify this one? jonas.eld@pixelpine.example filled in the pricing form asking what a five-person studio would pay.",
    ],
    signals: ["contact-sales", "form submission", "inbound lead", "new lead", "qualify", "qualified", "demo request"],
    requires: ["lead_email"],
    alsoReads: [],
  },
  {
    agent: "account-research",
    handles: "Builds a research brief on one company: what it sells, size, stack, news and who to talk to.",
    notFor: "Scoring a form submission (lead-qualifier) or tracking a named champion (champion-watcher).",
    examples: [
      "Pull together an account brief on Thistledown Media (thistledown.example): product, headcount and who leads engineering.",
      "Give me background on Orrin Payments ahead of a first call next week, especially their tech stack.",
    ],
    signals: ["research", "brief on", "account brief", "background on", "what do we know", "meeting prep", "tech stack"],
    requires: [],
    alsoReads: [],
  },
  {
    agent: "reply-triage",
    handles:
      "Labels one prospect's reply to outbound email, found by its Reply ID (interested, not_now, not_interested, " +
      "out_of_office, wrong_person or unsubscribe), and proposes the change to the lead record for approval.",
    notFor:
      "Writing the follow-up itself (follow-up-drafter), first-touch form submissions (lead-qualifier), " +
      "or a reply pasted without its Reply ID.",
    examples: [
      "Can you triage rpl_009? I think the person has left the company.",
      "What does rpl_007 mean for the sequence? Label it and propose the lead update.",
    ],
    signals: ["replied", "reply", "replies", "responded", "wrote back", "out of office", "unsubscribe", "wrong person", "triage"],
    requires: ["reply_id"],
    alsoReads: [],
  },
  {
    agent: "follow-up-drafter",
    handles:
      "Checks whether one lead who has gone quiet is due a follow-up, found by the lead's email address, and drafts it for approval.",
    notFor:
      "Deciding what a reply means (reply-triage), grading a call (call-grader), or a lead named without an email address.",
    examples: [
      "sofia.marchetti@lanternworks.example went silent after my pricing email. Is she due a follow-up?",
      "Write a check in for devon.achebe@copperline.example; nothing back from him since early March.",
    ],
    signals: ["follow-up", "follow up", "draft", "drafted", "nudge", "gone quiet", "check in", "write an email"],
    requires: ["lead_email"],
    alsoReads: [],
  },
  {
    agent: "pipeline-analyst",
    handles: "Answers questions about the open pipeline: coverage, totals by stage, stalled deals and forecast risk.",
    notFor: "Why one closed deal was lost (deal-postmortem) or fixing the records themselves (crm-hygiene).",
    examples: [
      "What are our open totals by stage right now, and is the forecast realistic?",
      "Which late-stage opportunities look like they will miss quota for us this quarter?",
    ],
    signals: [
      "pipeline",
      "pipelines",
      "forecast",
      "coverage",
      "stalled",
      "by stage",
      "quota",
      "this quarter",
      "commit",
      "slipping",
    ],
    requires: [],
    alsoReads: [],
  },
  {
    agent: "deal-postmortem",
    handles:
      "Explains why one closed-lost deal was lost, named by its opportunity id (such as OPP-1003), " +
      "and proposes a CRM loss-reason correction for approval.",
    notFor:
      "Open deals and forecasts (pipeline-analyst), deals we won (no agent reviews those), " +
      "or a deal named without its OPP id.",
    examples: [
      "Do a loss review of OPP-1001 for Cinderpath Software. The CRM blames price; I am not sure.",
      "Why did Halcyon Freight go elsewhere? It is OPP-1007, marked closed-lost.",
    ],
    signals: ["postmortem", "post-mortem", "closed lost", "closed-lost", "we lost", "loss review", "loss reason", "lost deal"],
    requires: ["opportunity_id"],
    alsoReads: [],
  },
  {
    agent: "crm-hygiene",
    handles:
      "Finds problems in CRM records (duplicates, missing fields, stale close dates, deals with no owner) and proposes fixes.",
    notFor: "Reading the pipeline as it stands (pipeline-analyst).",
    examples: [
      "Clean up the CRM: Juniper Row seems to exist twice and some opportunities have no owner.",
      "List the records with missing fields so the team can fix them before the board pack.",
    ],
    signals: ["crm", "duplicate", "duplicates", "dedupe", "missing fields", "no title", "stale", "clean up", "close date", "merge"],
    requires: [],
    alsoReads: [],
  },
  {
    agent: "champion-watcher",
    handles: "Tracks champions at customer and prospect accounts: job changes, departures and promotions, and what to do next.",
    notFor: "General company research (account-research).",
    examples: [
      "Teodor Lisk, who pushed for us at Bellwether Freight, was promoted. Does that change our plan there?",
      "Check whether any champion at our open accounts has a new role this quarter.",
    ],
    signals: ["champion", "champions", "changed jobs", "job change", "left the company", "new company", "new role", "promoted"],
    requires: [],
    alsoReads: [],
  },
  {
    agent: "call-grader",
    handles:
      "Grades one recorded sales call against the call rubric, by call id (such as CALL-1001) or found by " +
      "account and date, and gives two coaching points.",
    notFor:
      "Writing the email after the call (follow-up-drafter), or a transcript pasted into the chat: " +
      "it grades only calls the call recorder stored.",
    examples: [
      "How did CALL-1004 go? Give me a scorecard and two things to work on.",
      "Grade the call I had with Okonjo & Vane on 11 March.",
    ],
    // No "transcript": a pasted transcript is not a stored call, so the word
    // must not point the keyword count at call-grader (clarify/0005).
    signals: [
      "rubric",
      "coaching",
      "coach",
      "discovery call",
      "call recording",
      "talk ratio",
      "grade my call",
      "grade the call",
      "grade this call",
      "score the call",
      "scorecard",
    ],
    requires: [],
    alsoReads: ["call_id"],
  },
];

/** What to ask the user for when an input is missing. */
export const INPUT_LABELS: Record<InputKind, string> = {
  lead_email: "the lead's own email address (an @harbor.example address is the seller's and does not count)",
  opportunity_id: "the opportunity id, such as OPP-1003",
  reply_id: "the Reply ID, such as rpl_004",
  call_id: "the call id, such as CALL-1001",
};

/** Exact, case-sensitive lookup. The only place agent names are matched. */
export function findRoute(agent: string): Route | null {
  return ROUTES.find((route) => route.agent === agent) ?? null;
}

/** The description the router gives each peer in agent/subagents/. */
export function routeDescription(agent: AgentName): string {
  const route = findRoute(agent);
  if (route === null) throw new Error(`No route for ${agent}.`);
  return `${route.handles} Not for: ${route.notFor}`;
}

function labels(kinds: readonly InputKind[]): string {
  return kinds.map((kind) => INPUT_LABELS[kind]).join("; ");
}

/** The routing table as the model reads it. Rendered into the system prompt at build time. */
export function renderRoutingTable(): string {
  const lines = ["# Routing table", "", "These are the only agents you can hand a request to.", ""];
  for (const route of ROUTES) {
    lines.push(`## ${route.agent}`);
    lines.push(`Handles: ${route.handles}`);
    lines.push(`Not for: ${route.notFor}`);
    if (route.requires.length > 0) lines.push(`Needs in the message: ${labels(route.requires)}.`);
    if (route.alsoReads.length > 0) lines.push(`Uses if given: ${labels(route.alsoReads)}.`);
    lines.push("Examples:");
    for (const example of route.examples) lines.push(`- ${example}`);
    lines.push("");
  }
  return lines.join("\n").trimEnd();
}
