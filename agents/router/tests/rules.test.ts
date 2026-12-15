import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  LIMITS,
  NEXT_STEP,
  countQuestionMarks,
  detectInputs,
  handOffRefusal,
  hasSignal,
  isSingleQuestion,
  keywordVerdict,
  matchRoutes,
  missingInputs,
  normalize,
  validateDecision,
  validateHandOff,
} from "../agent/lib/rules.ts";
import { RECORDED_OUTCOMES } from "../agent/lib/types.ts";
import type { RouteMatch } from "../agent/lib/types.ts";

describe("normalize", () => {
  it("lower-cases and collapses whitespace", () => {
    assert.equal(normalize("  Draft a\n\tFollow-Up  "), "draft a follow-up");
  });
});

describe("hasSignal", () => {
  it("matches whole words and phrases, ignoring case", () => {
    assert.equal(hasSignal("Please TRIAGE this", "triage"), true);
    assert.equal(hasSignal("We have a new   lead today", "new lead"), true);
    assert.equal(hasSignal("a closed-lost deal", "closed-lost"), true);
  });

  it("does not match inside a longer word", () => {
    assert.equal(hasSignal("an upgrade path", "grade"), false);
    assert.equal(hasSignal("underscore", "score"), false);
    assert.equal(hasSignal("recommit", "commit"), false);
  });

  it("does not match one half of a hyphenated word", () => {
    assert.equal(hasSignal("an enterprise-grade platform", "grade"), false);
    assert.equal(hasSignal("a draft-quality plan", "draft"), false);
    assert.equal(hasSignal("pre-qualify", "qualify"), false);
  });

  it("matches next to punctuation", () => {
    assert.equal(hasSignal("Is this in the CRM?", "crm"), true);
    assert.equal(hasSignal("(pipeline)", "pipeline"), true);
  });
});

describe("matchRoutes", () => {
  it("returns nothing when no signal appears", () => {
    assert.deepEqual(matchRoutes("Book me a flight to Lisbon."), []);
    assert.deepEqual(matchRoutes(""), []);
  });

  it("counts distinct signals and sorts best first", () => {
    const matches = matchRoutes("Is the pipeline forecast wrong because of duplicates in the CRM?");
    assert.deepEqual(
      matches.map((match) => [match.agent, match.score]),
      [
        ["pipeline-analyst", 2],
        ["crm-hygiene", 2],
      ],
    );
    assert.deepEqual(matches[0]!.matchedSignals, ["pipeline", "forecast"]);
  });

  it("counts a repeated signal once", () => {
    const [match] = matchRoutes("pipeline pipeline pipeline");
    assert.equal(match!.score, 1);
  });

  it("does not hand a sentence about a lead score to call-grader", () => {
    assert.deepEqual(matchRoutes("We need an enterprise-grade platform; what is your lead score for them"), []);
    assert.deepEqual(matchRoutes("What grade would you give this quarter?").map((match) => match.agent), [
      "pipeline-analyst",
    ]);
  });

  it("does not point a pasted transcript at call-grader by the word 'transcript'", () => {
    // call-grader grades only stored calls; a pasted transcript is CLARIFY (clarify/0005).
    assert.deepEqual(matchRoutes("Here is the transcript of a call. Grade it: [00:01] Rep: hi"), []);
    // A stored call is still found by the phrases that refer to one.
    assert.equal(matchRoutes("Grade the call recording from Saltmarsh")[0]?.agent, "call-grader");
  });

  it("matches common plurals and tenses", () => {
    assert.equal(matchRoutes("Sort these replies")[0]?.agent, "reply-triage");
    assert.equal(matchRoutes("I drafted nothing yet")[0]?.agent, "follow-up-drafter");
    assert.equal(matchRoutes("Compare the two pipelines")[0]?.agent, "pipeline-analyst");
  });

  it("counts a record id as a signal for the agent that looks it up", () => {
    assert.deepEqual(matchRoutes("OPP-1003 please")[0], {
      agent: "deal-postmortem",
      score: 1,
      matchedSignals: ["OPP-1003"],
    });
    assert.equal(matchRoutes("what about rpl_004")[0]?.agent, "reply-triage");
    assert.equal(matchRoutes("CALL-1001?")[0]?.agent, "call-grader");
    // An email address belongs to two agents, so it is not a signal for either.
    assert.deepEqual(matchRoutes("priya.raman@tallgrass.example"), []);
  });

  it("says so when two agents share the words, and leaves the choice to the model", () => {
    const matches = matchRoutes("Draft a reply");
    assert.deepEqual(matches.map((match) => match.agent).sort(), ["follow-up-drafter", "reply-triage"]);
    assert.equal(keywordVerdict(matches), "ambiguous");
  });
});

describe("keywordVerdict", () => {
  const match = (agent: RouteMatch["agent"], score: number): RouteMatch => ({ agent, score, matchedSignals: [] });

  it("is none with no matches and single with one", () => {
    assert.equal(keywordVerdict([]), "none");
    assert.equal(keywordVerdict([match("call-grader", 1)]), "single");
  });

  it("is single only when the leader is clear", () => {
    assert.equal(keywordVerdict([match("call-grader", 3), match("crm-hygiene", 1)]), "single");
    assert.equal(keywordVerdict([match("call-grader", 2), match("crm-hygiene", 1)]), "ambiguous");
    assert.equal(keywordVerdict([match("call-grader", 2), match("crm-hygiene", 2)]), "ambiguous");
    assert.equal(LIMITS.clearLead, 2);
  });
});

describe("detectInputs: email addresses", () => {
  it("finds a lead's address and reports it", () => {
    assert.deepEqual(detectInputs("Email: Priya.Raman@Tallgrass.example").leadEmails, ["priya.raman@tallgrass.example"]);
    assert.deepEqual(detectInputs("Priya at Tallgrass").leadEmails, []);
    assert.deepEqual(detectInputs("reach me @ noon").leadEmails, []);
  });

  it("does not count the seller's own address as the lead's", () => {
    const detected = detectInputs("Qualify Priya from Tallgrass, cc me at sam@harbor.example");
    assert.deepEqual(detected.leadEmails, []);
    assert.deepEqual(detected.sellerEmails, ["sam@harbor.example"]);
    assert.deepEqual(detectInputs("nina@mail.harbor.example").leadEmails, []);
    // A different company whose name merely ends the same way is a lead.
    assert.deepEqual(detectInputs("ana@safeharbor.example").leadEmails, ["ana@safeharbor.example"]);
  });

  it("separates the two when both are present, and lists each address once", () => {
    const detected = detectInputs(
      "From priya.raman@tallgrass.example, cc sam@harbor.example and priya.raman@tallgrass.example, also jo@pixelpine.example.",
    );
    assert.deepEqual(detected.leadEmails, ["priya.raman@tallgrass.example", "jo@pixelpine.example"]);
    assert.deepEqual(detected.sellerEmails, ["sam@harbor.example"]);
  });

  it("rejects a@b.c and accepts a non-ASCII local part", () => {
    assert.deepEqual(detectInputs("a@b.c").leadEmails, []);
    assert.deepEqual(detectInputs("write to zoë.müller@grünwald.example today").leadEmails, [
      "zoë.müller@grünwald.example",
    ]);
  });
});

describe("detectInputs: record ids", () => {
  it("finds ids in the format each peer documents", () => {
    assert.deepEqual(detectInputs("Score call-1042 and CALL-1001").callIds, ["CALL-1042", "CALL-1001"]);
    assert.deepEqual(detectInputs("We lost opp-1003 (OPP-1003).").opportunityIds, ["OPP-1003"]);
    assert.deepEqual(detectInputs("Reply ID: RPL_004").replyIds, ["rpl_004"]);
  });

  it("does not read a time, a date or a bare number as a call id", () => {
    for (const text of [
      "Grade my call 30 minutes ago",
      "Grade the call 14 March",
      "score call #88 please",
      "Call ID: 1042",
      "CALL-7",
      "Grade my call from this morning",
    ]) {
      assert.deepEqual(detectInputs(text).callIds, [], text);
    }
  });

  it("does not read another system's reference as an opportunity or reply id", () => {
    assert.deepEqual(detectInputs("the Orchard deal (DEAL-2291)").opportunityIds, []);
    assert.deepEqual(detectInputs("reply 004, see rpl-004").replyIds, []);
  });
});

describe("missingInputs", () => {
  it("reports what a route requires and the text lacks", () => {
    assert.deepEqual(missingInputs("lead-qualifier", "Priya wants a demo"), ["lead_email"]);
    assert.deepEqual(missingInputs("lead-qualifier", "from priya.raman@tallgrass.example"), []);
    assert.deepEqual(missingInputs("follow-up-drafter", "Nudge Priya at Tallgrass"), ["lead_email"]);
    assert.deepEqual(missingInputs("deal-postmortem", "Why did we lose Orchard (DEAL-2291)?"), ["opportunity_id"]);
    assert.deepEqual(missingInputs("deal-postmortem", "Why did we lose OPP-1003?"), []);
    assert.deepEqual(missingInputs("reply-triage", "She replied: not now."), ["reply_id"]);
    assert.deepEqual(missingInputs("reply-triage", "Reply ID: rpl_004"), []);
  });

  it("lets a call without an id through, because call-grader can look the call up", () => {
    assert.deepEqual(missingInputs("call-grader", "Grade my call with Saltmarsh from this morning"), []);
  });

  it("is empty for routes with no requirements and for unknown agents", () => {
    assert.deepEqual(missingInputs("pipeline-analyst", "anything"), []);
    assert.deepEqual(missingInputs("billing", "anything"), []);
  });
});

describe("isSingleQuestion", () => {
  it("accepts one question", () => {
    assert.equal(isSingleQuestion("Do you want research on Tallgrass, or its open deals?"), true);
    assert.equal(isSingleQuestion("  Which call do you mean?  "), true);
  });

  it("ignores question marks inside quotes and URLs", () => {
    assert.equal(isSingleQuestion('Did you mean "What does Harbor cost?" as a lead to qualify?'), true);
    assert.equal(isSingleQuestion("Did you mean “What does Harbor cost?” as a lead to qualify?"), true);
    assert.equal(isSingleQuestion("Did you mean 'Who owns this?' as a CRM question?"), true);
    assert.equal(isSingleQuestion("Is https://tallgrass.example/pricing?plan=team the page you mean?"), true);
    assert.equal(countQuestionMarks("Don't you mean the call's transcript?"), 1);
  });

  it("accepts a full-width question mark", () => {
    assert.equal(isSingleQuestion("Which call do you mean？"), true);
  });

  it("rejects none, several, statements, fragments and overlong text", () => {
    assert.equal(isSingleQuestion(""), false);
    assert.equal(isSingleQuestion("?"), false);
    assert.equal(isSingleQuestion("Which?"), false);
    assert.equal(isSingleQuestion("1234567890?"), false);
    assert.equal(isSingleQuestion("Tell me more."), false);
    assert.equal(isSingleQuestion("Which call? And which rep?"), false);
    assert.equal(isSingleQuestion("Which call is it? Thanks."), false);
    assert.equal(isSingleQuestion(`${"a".repeat(LIMITS.maxQuestionChars)}?`), false);
  });
});

describe("validateDecision", () => {
  it("accepts CLARIFY with one question and no agent", () => {
    assert.deepEqual(
      validateDecision({ outcome: "CLARIFY", agent: null, question: "Research, or its open deals?" }, "Tallgrass"),
      { ok: true },
    );
  });

  it("refuses CLARIFY with an agent, no question, or two questions", () => {
    assert.equal(validateDecision({ outcome: "CLARIFY", agent: "call-grader", question: "Which call?" }, "x").ok, false);
    assert.equal(validateDecision({ outcome: "CLARIFY", agent: null, question: null }, "x").ok, false);
    assert.equal(
      validateDecision({ outcome: "CLARIFY", agent: null, question: "Which call? Why that one?" }, "x").ok,
      false,
    );
  });

  it("accepts NEEDS_INPUT for an agent whose required input the request lacks", () => {
    assert.deepEqual(
      validateDecision(
        { outcome: "NEEDS_INPUT", agent: "lead-qualifier", question: null },
        "Qualify Priya from Tallgrass. I don't have her email.",
      ),
      { ok: true },
    );
    // The seller's own address does not make the lead's address present.
    assert.deepEqual(
      validateDecision(
        { outcome: "NEEDS_INPUT", agent: "lead-qualifier", question: null },
        "Qualify Priya from Tallgrass, cc me at sam@harbor.example",
      ),
      { ok: true },
    );
  });

  it("refuses NEEDS_INPUT when nothing is missing, and points at hand_off", () => {
    const present = validateDecision(
      { outcome: "NEEDS_INPUT", agent: "lead-qualifier", question: null },
      "Form from priya.raman@tallgrass.example",
    );
    assert.ok(!present.ok);
    assert.match(present.problem, /hand_off/);
    const noNeeds = validateDecision({ outcome: "NEEDS_INPUT", agent: "pipeline-analyst", question: null }, "coverage");
    assert.ok(!noNeeds.ok);
  });

  it("refuses NEEDS_INPUT without an agent, with a question, for the router or for an unknown agent", () => {
    for (const decision of [
      { outcome: "NEEDS_INPUT" as const, agent: null, question: null },
      { outcome: "NEEDS_INPUT" as const, agent: "  ", question: null },
      { outcome: "NEEDS_INPUT" as const, agent: "lead-qualifier", question: "What is her email address?" },
      { outcome: "NEEDS_INPUT" as const, agent: "router", question: null },
      { outcome: "NEEDS_INPUT" as const, agent: "billing-bot", question: null },
    ]) {
      assert.equal(validateDecision(decision, "Qualify Priya.").ok, false, JSON.stringify(decision));
    }
  });

  it("accepts NO_FIT only with no agent and no question", () => {
    assert.deepEqual(validateDecision({ outcome: "NO_FIT", agent: null, question: null }, "Book a flight"), { ok: true });
    assert.equal(validateDecision({ outcome: "NO_FIT", agent: "crm-hygiene", question: null }, "x").ok, false);
    assert.equal(validateDecision({ outcome: "NO_FIT", agent: null, question: "Anything else today?" }, "x").ok, false);
  });
});

describe("validateHandOff", () => {
  it("accepts a full message to a known agent", () => {
    assert.deepEqual(validateHandOff("pipeline-analyst", "How much pipeline coverage do we have for Q1?"), { ok: true });
  });

  it("refuses a message too short to be a whole task", () => {
    assert.equal(validateHandOff("pipeline-analyst", "coverage?").ok, false);
    assert.equal(validateHandOff("pipeline-analyst", "   " + "x".repeat(19) + "   ").ok, false);
  });

  it("carries a call id with a pasted transcript of realistic length", () => {
    const line = "Rep: So how long does a release take you today, start to end?\n";
    const message = `Grade CALL-1004.\n${line.repeat(200)}`;
    assert.ok(message.length > 12_000);
    assert.deepEqual(validateHandOff("call-grader", message), { ok: true });
  });

  it("accepts a pasted transcript with no call id: refusing it is a prompt rule, not code", () => {
    // Code cannot tell a pasted transcript from a request that names a stored call
    // by account and date (call-grader requires nothing). README: "Not enforced in code".
    const check = validateHandOff("call-grader", "Here is a pasted transcript, grade it please.\nRep: hi\nProspect: hello");
    assert.deepEqual(check, { ok: true });
  });

  it("refuses a message over the limit and tells the model not to shorten it", () => {
    assert.equal(validateHandOff("pipeline-analyst", "x".repeat(LIMITS.maxMessageChars)).ok, true);
    const check = validateHandOff("pipeline-analyst", "x".repeat(LIMITS.maxMessageChars + 1));
    assert.ok(!check.ok);
    assert.match(check.problem, /Do not shorten/);
    assert.match(check.problem, /id/);
  });

  it("refuses unknown agents and the router, and lists the allowed agents", () => {
    const check = validateHandOff("billing-bot", "Please refund invoice 1182 for Tallgrass.");
    assert.ok(!check.ok && check.problem.includes("call-grader") && check.missingInputs.length === 0);
    assert.equal(validateHandOff("router", "Route this request somewhere else please.").ok, false);
    assert.equal(validateHandOff(" Call-Grader ", "Grade CALL-1001 against the rubric.").ok, false);
  });

  it("requires the input in the message itself, because the peer sees nothing else", () => {
    const check = validateHandOff("lead-qualifier", "Qualify the lead whose form the user pasted earlier.");
    assert.ok(!check.ok);
    assert.deepEqual(check.missingInputs, ["lead_email"]);
    assert.match(check.problem, /CLARIFY/);
    assert.match(check.problem, /NEEDS_INPUT/);
  });

  it("refuses a lead hand-off that carries only the seller's own address", () => {
    for (const agent of ["lead-qualifier", "follow-up-drafter"]) {
      const check = validateHandOff(agent, "Qualify Priya from Tallgrass, cc me at sam@harbor.example");
      assert.ok(!check.ok, agent);
      assert.deepEqual(check.missingInputs, ["lead_email"]);
    }
    assert.deepEqual(
      validateHandOff("lead-qualifier", "Form from priya.raman@tallgrass.example, cc sam@harbor.example"),
      { ok: true },
    );
  });

  it("refuses a postmortem or a triage without the id the peer looks up", () => {
    assert.deepEqual(
      (validateHandOff("deal-postmortem", "We lost Orchard Systems (DEAL-2291). Why?") as { missingInputs: string[] })
        .missingInputs,
      ["opportunity_id"],
    );
    assert.deepEqual(
      (validateHandOff("reply-triage", 'She replied: "Not now, try me in 2028."') as { missingInputs: string[] })
        .missingInputs,
      ["reply_id"],
    );
  });
});

describe("handOffRefusal (hand_off's approval policy)", () => {
  it("lets a hand-off that passes validateHandOff run", () => {
    assert.equal(
      handOffRefusal({ reasons: ["x"], agent: "deal-postmortem", message: "Why did we lose OPP-1003 last quarter?" }),
      null,
    );
  });

  it("refuses with validateHandOff's problem, so the rule text lives in one place", () => {
    const message = "Draft a follow-up to Priya at Tallgrass, she has gone quiet.";
    const reason = handOffRefusal({ agent: "follow-up-drafter", message });
    const check = validateHandOff("follow-up-drafter", message);
    assert.equal(check.ok, false);
    assert.ok(reason !== null && !check.ok && reason.endsWith(check.problem));
    assert.match(reason, /nothing was sent/);
    assert.match(handOffRefusal({ agent: "router", message: "Please route this request somewhere." }) ?? "", /itself/);
    assert.match(handOffRefusal({ agent: "lead-qualifier", message: "short" }) ?? "", /characters/);
  });

  it("leaves input it cannot read to the schema and execute", () => {
    for (const input of [undefined, null, "text", {}, { agent: "call-grader" }, { agent: 1, message: "x" }]) {
      assert.equal(handOffRefusal(input), null);
    }
  });
});

describe("NEXT_STEP", () => {
  it("has a next step for every recorded outcome, and none tells the model to hand off", () => {
    for (const outcome of RECORDED_OUTCOMES) {
      assert.ok(NEXT_STEP[outcome].length > 0);
      assert.doesNotMatch(NEXT_STEP[outcome], /^Call hand_off/);
    }
    assert.match(NEXT_STEP.CLARIFY, /Do not call hand_off/);
    assert.match(NEXT_STEP.NEEDS_INPUT, /Do not call hand_off/);
  });

  it("does not tell a user with a missing input that no agent handles the request", () => {
    assert.match(NEXT_STEP.NEEDS_INPUT, /which agent handles/);
    assert.match(NEXT_STEP.NO_FIT, /none of the agents handles/);
  });
});
