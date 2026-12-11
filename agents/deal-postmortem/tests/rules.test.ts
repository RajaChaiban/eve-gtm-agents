import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  agreesWithCrm,
  approvalPrompt,
  dealEligibility,
  findSource,
  lessonProblem,
  LIMITS,
  negationBefore,
  normalizeOpportunityId,
  normalizeText,
  quoteAppearsIn,
  quoteLengthProblem,
  unwrapQuote,
  validateCrmUpdate,
  validateFinding,
  verifyEvidence,
  wordCount,
} from "../agent/lib/rules.ts";
import type { Finding } from "../agent/lib/rules.ts";
import type { Deal, EvidenceQuote } from "../agent/lib/types.ts";

const EMAIL =
  "We are going with Quayside. Their preview environments worked out of the box in our trial. " +
  "It was a close call.";
const CALL = "Honestly it was not about money in the end. The team already knows Quayside.";

function deal(overrides: Partial<Deal> = {}): Deal {
  return {
    id: "OPP-2001",
    account: "Test Account",
    domain: "test.example",
    amount: 50000,
    stage: "closed_lost",
    closedOn: "2026-03-01",
    owner: "Test Rep",
    crmLossReason: "price",
    crmLossNote: "Too expensive.",
    sources: [
      { id: "OPP-2001-E1", kind: "email", date: "2026-02-20", author: "Buyer", text: EMAIL },
      { id: "OPP-2001-C1", kind: "call", date: "2026-02-25", author: "Buyer", text: CALL },
    ],
    ...overrides,
  };
}

const goodEvidence: EvidenceQuote[] = [
  { sourceId: "OPP-2001-E1", quote: "We are going with Quayside." },
  { sourceId: "OPP-2001-C1", quote: "it was not about money in the end" },
];

function finding(overrides: Partial<Finding> = {}): Finding {
  return {
    evidence: goodEvidence,
    primaryReason: "competitor",
    agreesWithCrm: false,
    lesson: "Ask early which tools the team has used before.",
    ...overrides,
  };
}

describe("normalizeOpportunityId", () => {
  it("trims and upper-cases a valid id", () => {
    assert.equal(normalizeOpportunityId("  opp-1003 "), "OPP-1003");
    assert.equal(normalizeOpportunityId("OPP-1003"), "OPP-1003");
  });

  it("rejects anything that is not OPP- plus four digits", () => {
    for (const raw of ["", "1003", "OPP-103", "OPP-10030", "OPP 1003", "DEAL-1003", "OPP-1003-E1"]) {
      assert.equal(normalizeOpportunityId(raw), null, raw);
    }
  });
});

describe("normalizeText", () => {
  it("collapses whitespace and line breaks", () => {
    assert.equal(normalizeText("  one\n\ntwo\t three four "), "one two three four");
  });

  it("turns typographic quotes and dashes into plain ones", () => {
    assert.equal(normalizeText("I can’t “justify” it — sorry"), "I can't \"justify\" it - sorry");
  });

  it("keeps case and punctuation", () => {
    assert.equal(normalizeText("Not About Money."), "Not About Money.");
  });
});

describe("unwrapQuote", () => {
  it("removes one pair of matching quotation marks", () => {
    assert.equal(unwrapQuote('"it was a close call"'), "it was a close call");
    assert.equal(unwrapQuote("“it was a close call”"), "it was a close call");
    assert.equal(unwrapQuote("'it was a close call'"), "it was a close call");
  });

  it("leaves unmatched or inner marks alone", () => {
    assert.equal(unwrapQuote('"it was a close call'), '"it was a close call');
    assert.equal(unwrapQuote('he said "no" twice'), 'he said "no" twice');
    assert.equal(unwrapQuote('"'), '"');
  });
});

describe("quoteAppearsIn", () => {
  it("accepts a continuous span, whole or partial", () => {
    assert.ok(quoteAppearsIn("We are going with Quayside.", EMAIL));
    assert.ok(quoteAppearsIn("worked out of the box in our trial", EMAIL));
    assert.ok(quoteAppearsIn(EMAIL, EMAIL));
  });

  it("ignores differences in whitespace, wrapping quote marks and typographic quotes", () => {
    assert.ok(quoteAppearsIn("We are  going\nwith Quayside.", EMAIL));
    assert.ok(quoteAppearsIn('"It was a close call."', EMAIL));
    assert.ok(quoteAppearsIn("I can't justify it", "Frankly I can’t justify it."));
    assert.ok(quoteAppearsIn('"Good enough" is how he put it', "“Good enough” is how he put it."));
  });

  it("rejects a paraphrase, a changed word and a changed case", () => {
    assert.ok(!quoteAppearsIn("We have decided to go with Quayside.", EMAIL));
    assert.ok(!quoteAppearsIn("We are going with Driftdeploy.", EMAIL));
    assert.ok(!quoteAppearsIn("we are going with quayside.", EMAIL));
  });

  it("rejects an ellipsis and sentences stitched from different places", () => {
    assert.ok(!quoteAppearsIn("We are going with Quayside... It was a close call.", EMAIL));
    assert.ok(!quoteAppearsIn("We are going with Quayside. It was a close call.", EMAIL));
  });

  it("rejects an empty quote and a quote from another source", () => {
    assert.ok(!quoteAppearsIn("", EMAIL));
    assert.ok(!quoteAppearsIn('""', EMAIL));
    assert.ok(!quoteAppearsIn("it was not about money in the end", EMAIL));
  });
});

describe("wordCount", () => {
  it("counts words separated by any whitespace", () => {
    assert.equal(wordCount(""), 0);
    assert.equal(wordCount("   "), 0);
    assert.equal(wordCount("one"), 1);
    assert.equal(wordCount(" one  two\nthree "), 3);
  });
});

describe("quoteLengthProblem", () => {
  it("accepts a quote within the limits", () => {
    assert.equal(quoteLengthProblem("We are going with Quayside."), null);
  });

  it("rejects too few words or too few characters", () => {
    assert.match(quoteLengthProblem("Quayside.") ?? "", /too short/);
    assert.match(quoteLengthProblem("a b c d e") ?? "", /too short/);
    assert.match(quoteLengthProblem("extraordinarily uncompromising requirements") ?? "", /too short/);
  });

  it("does not count wrapping quote marks toward the length", () => {
    assert.equal("it was a close call".length, LIMITS.minQuoteChars - 1);
    assert.match(quoteLengthProblem('"it was a close call"') ?? "", /too short/);
  });

  it("rejects a quote over the maximum and accepts one at it", () => {
    const atLimit = "word ".repeat(LIMITS.maxQuoteChars / 5).trim().padEnd(LIMITS.maxQuoteChars, "x");
    assert.equal(atLimit.length, LIMITS.maxQuoteChars);
    assert.equal(quoteLengthProblem(atLimit), null);
    assert.match(quoteLengthProblem(`${atLimit}x`) ?? "", /too long/);
  });
});

describe("findSource", () => {
  it("finds a source of the deal, ignoring case and padding", () => {
    assert.equal(findSource(deal(), " opp-2001-e1 ")?.kind, "email");
  });

  it("returns null for a source of another deal", () => {
    assert.equal(findSource(deal(), "OPP-1001-E1"), null);
    assert.equal(findSource(deal({ sources: [] }), "OPP-2001-E1"), null);
  });
});

describe("dealEligibility", () => {
  it("allows a closed-lost deal with a CRM reason and sources", () => {
    assert.deepEqual(dealEligibility(deal()), { eligible: true, blockers: [] });
  });

  it("blocks an open deal and a won deal", () => {
    const open = dealEligibility(deal({ stage: "open", crmLossReason: null }));
    assert.equal(open.eligible, false);
    assert.match(open.blockers.join(" "), /is open, not closed lost/);
    const won = dealEligibility(deal({ stage: "closed_won", crmLossReason: null }));
    assert.match(won.blockers.join(" "), /is closed won, not closed lost/);
  });

  it("blocks a deal with nothing to quote from", () => {
    const result = dealEligibility(deal({ sources: [] }));
    assert.equal(result.eligible, false);
    assert.match(result.blockers.join(" "), /no notes, emails or call snippets/);
  });

  it("blocks a closed-lost deal with no CRM reason", () => {
    assert.match(dealEligibility(deal({ crmLossReason: null })).blockers.join(" "), /no loss reason/);
  });

  it("reports every blocker at once", () => {
    assert.equal(dealEligibility(deal({ stage: "open", crmLossReason: null, sources: [] })).blockers.length, 2);
  });

  it("allows the CRM catch-all reason", () => {
    assert.equal(dealEligibility(deal({ crmLossReason: "other" })).eligible, true);
  });
});

describe("verifyEvidence", () => {
  it("accepts verbatim quotes and lists the sources they came from", () => {
    assert.deepEqual(verifyEvidence(goodEvidence, deal()), {
      ok: true,
      problems: [],
      verifiedSourceIds: ["OPP-2001-E1", "OPP-2001-C1"],
    });
  });

  it("accepts two different quotes from one source", () => {
    const result = verifyEvidence(
      [
        { sourceId: "OPP-2001-E1", quote: "We are going with Quayside." },
        { sourceId: "OPP-2001-E1", quote: "It was a close call." },
      ],
      deal(),
    );
    assert.equal(result.ok, true);
    assert.deepEqual(result.verifiedSourceIds, ["OPP-2001-E1"]);
  });

  it("rejects an invented quote and names which one", () => {
    const result = verifyEvidence(
      [goodEvidence[0]!, { sourceId: "OPP-2001-C1", quote: "Quayside was cheaper than Harbor by a lot" }],
      deal(),
    );
    assert.equal(result.ok, false);
    assert.equal(result.problems.length, 1);
    assert.match(result.problems[0]!, /^Quote 2 does not appear word for word in OPP-2001-C1/);
    assert.deepEqual(result.verifiedSourceIds, ["OPP-2001-E1"]);
  });

  it("rejects a real quote attributed to the wrong source", () => {
    const result = verifyEvidence(
      [goodEvidence[0]!, { sourceId: "OPP-2001-E1", quote: "it was not about money in the end" }],
      deal(),
    );
    assert.match(result.problems.join(" "), /Quote 2 does not appear word for word in OPP-2001-E1/);
  });

  it("rejects a source id that is not on the deal", () => {
    const result = verifyEvidence(
      [goodEvidence[0]!, { sourceId: "OPP-9999-E1", quote: "We are going with Quayside." }],
      deal(),
    );
    assert.match(result.problems.join(" "), /Quote 2 cites source "OPP-9999-E1", which is not a source of OPP-2001/);
  });

  it("rejects a quote that is real but too short to mean anything", () => {
    const result = verifyEvidence([goodEvidence[0]!, { sourceId: "OPP-2001-E1", quote: "Quayside" }], deal());
    assert.match(result.problems.join(" "), /Quote 2 is too short/);
  });

  it("rejects the same quote given twice, even with different spacing", () => {
    const result = verifyEvidence(
      [goodEvidence[0]!, { sourceId: "opp-2001-e1", quote: '"We are  going with Quayside."' }],
      deal(),
    );
    assert.match(result.problems.join(" "), /Quote 2 repeats or overlaps an earlier quote/);
  });

  it("rejects too few and too many quotes", () => {
    assert.match(verifyEvidence([goodEvidence[0]!], deal()).problems.join(" "), /at least 2 evidence quotes \(got 1\)/);
    assert.match(verifyEvidence([], deal()).problems.join(" "), /at least 2 evidence quotes \(got 0\)/);
    const many = Array.from({ length: LIMITS.maxQuotes + 1 }, () => goodEvidence[0]!);
    assert.match(verifyEvidence(many, deal()).problems.join(" "), /at most 6 evidence quotes \(got 7\)/);
  });

  it("reports every bad quote, not only the first", () => {
    const result = verifyEvidence(
      [
        { sourceId: "OPP-2001-E1", quote: "They said the price was far too high" },
        { sourceId: "nope", quote: "We are going with Quayside." },
      ],
      deal(),
    );
    assert.equal(result.problems.length, 2);
    assert.deepEqual(result.verifiedSourceIds, []);
  });
});

describe("agreesWithCrm", () => {
  it("is true only for the same reason", () => {
    assert.equal(agreesWithCrm("price", "price"), true);
    assert.equal(agreesWithCrm("competitor", "price"), false);
  });

  it("is never true for the catch-all or a missing reason", () => {
    assert.equal(agreesWithCrm("no_decision", "other"), false);
    assert.equal(agreesWithCrm("price", null), false);
  });
});

describe("lessonProblem", () => {
  it("accepts a short lesson", () => {
    assert.equal(lessonProblem("Ask early which tools the team has used before."), null);
  });

  it("rejects a blank lesson and an essay", () => {
    assert.match(lessonProblem("  \n ") ?? "", /empty/);
    assert.equal(lessonProblem("x".repeat(LIMITS.maxLessonChars)), null);
    assert.match(lessonProblem("x".repeat(LIMITS.maxLessonChars + 1)) ?? "", /241 characters/);
  });
});

describe("validateFinding", () => {
  it("accepts a finding that disagrees with the CRM and asks for a write-back", () => {
    assert.deepEqual(validateFinding(finding(), deal()), {
      ok: true,
      agreesWithCrm: false,
      writeBackNeeded: true,
    });
  });

  it("accepts a finding that agrees with the CRM and asks for no write-back", () => {
    const result = validateFinding(finding({ primaryReason: "price", agreesWithCrm: true }), deal());
    assert.deepEqual(result, { ok: true, agreesWithCrm: true, writeBackNeeded: false });
  });

  it("rejects agreesWithCrm that contradicts the two reasons, in both directions", () => {
    const saysAgree = validateFinding(finding({ agreesWithCrm: true }), deal());
    assert.equal(saysAgree.ok, false);
    assert.match(saysAgree.ok ? "" : saysAgree.problems.join(" "), /agreesWithCrm must be false/);
    const saysDisagree = validateFinding(finding({ primaryReason: "price", agreesWithCrm: false }), deal());
    assert.match(saysDisagree.ok ? "" : saysDisagree.problems.join(" "), /agreesWithCrm must be true/);
  });

  it("never lets a finding agree with the CRM catch-all", () => {
    const other = deal({ crmLossReason: "other" });
    assert.equal(validateFinding(finding({ agreesWithCrm: true }), other).ok, false);
    assert.deepEqual(validateFinding(finding(), other), { ok: true, agreesWithCrm: false, writeBackNeeded: true });
  });

  it("rejects a finding with one invented quote", () => {
    const result = validateFinding(
      finding({ evidence: [goodEvidence[0]!, { sourceId: "OPP-2001-C1", quote: "They told us Harbor was too slow" }] }),
      deal(),
    );
    assert.equal(result.ok, false);
    assert.match(result.ok ? "" : result.problems.join(" "), /Quote 2 does not appear word for word/);
  });

  it("rejects a blank lesson", () => {
    const result = validateFinding(finding({ lesson: " " }), deal());
    assert.deepEqual(result, { ok: false, problems: ["The lesson is empty."] });
  });

  it("collects evidence, agreement and lesson problems together", () => {
    const result = validateFinding(finding({ evidence: [], agreesWithCrm: true, lesson: "" }), deal());
    assert.equal(result.ok ? 0 : result.problems.length, 3);
  });

  it("rejects any finding on a deal that is not eligible, whatever the quotes", () => {
    const won = validateFinding(finding(), deal({ stage: "closed_won", crmLossReason: null }));
    assert.deepEqual(won, { ok: false, problems: ["The deal is closed won, not closed lost."] });
    const empty = validateFinding(finding({ evidence: [] }), deal({ sources: [] }));
    assert.equal(empty.ok ? 0 : empty.problems.length, 1);
  });
});

describe("validateCrmUpdate", () => {
  it("allows a different reason on verified evidence and returns the previous one", () => {
    assert.deepEqual(validateCrmUpdate(deal(), goodEvidence, "competitor"), { ok: true, previousReason: "price" });
  });

  it("allows replacing the CRM catch-all", () => {
    const result = validateCrmUpdate(deal({ crmLossReason: "other" }), goodEvidence, "no_decision");
    assert.deepEqual(result, { ok: true, previousReason: "other" });
  });

  it("refuses to write the reason the CRM already has", () => {
    const result = validateCrmUpdate(deal(), goodEvidence, "price");
    assert.equal(result.ok, false);
    assert.match(result.ok ? "" : result.problems.join(" "), /already says "price"/);
  });

  it("refuses an invented quote even though a person approved the call", () => {
    const result = validateCrmUpdate(
      deal(),
      [goodEvidence[0]!, { sourceId: "OPP-2001-C1", quote: "We picked the cheapest vendor on the list" }],
      "competitor",
    );
    assert.equal(result.ok, false);
  });

  it("refuses a deal that is open, won or has no sources", () => {
    assert.equal(validateCrmUpdate(deal({ stage: "open", crmLossReason: null }), goodEvidence, "price").ok, false);
    assert.equal(validateCrmUpdate(deal({ stage: "closed_won", crmLossReason: null }), goodEvidence, "price").ok, false);
    assert.equal(validateCrmUpdate(deal({ sources: [] }), goodEvidence, "competitor").ok, false);
  });
});

// Regression tests for review findings. NOTE is the text of fixture OPP-1012-N1.
const NOTE =
  "Four follow-ups since the demo, no reply to any of them. Their office manager " +
  "said the engineering lead is busy with a release and has not chosen anything. " +
  "No competitor mentioned, no budget discussed.";

function noteDeal(): Deal {
  return deal({ sources: [{ id: "OPP-2001-N1", kind: "note", date: "2026-02-20", author: "Rep", text: NOTE }] });
}

describe("quote boundaries", () => {
  it("rejects a span cut in the middle of a word, at either end", () => {
    assert.ok(!quoteAppearsIn("ompetitor mentioned, no budget discusse", NOTE));
    assert.ok(!quoteAppearsIn("ompetitor mentioned, no budget discussed", NOTE));
    assert.ok(!quoteAppearsIn("No competitor mentioned, no budget discusse", NOTE));
    assert.ok(!quoteAppearsIn("t justify it at all", "Frankly I can't justify it at all."));
  });

  it("accepts a span that starts or ends at punctuation or a whole hyphenated word", () => {
    assert.ok(quoteAppearsIn("No competitor mentioned, no budget discussed", NOTE));
    assert.ok(quoteAppearsIn("Four follow-ups since the demo", NOTE));
    assert.ok(quoteAppearsIn("Good enough is how he put it", "'Good enough is how he put it', twice."));
    assert.ok(quoteAppearsIn("this is a non-starter for us", "Frankly - this is a non-starter for us, sadly."));
    assert.ok(quoteAppearsIn("a 9,000-person freight carrier", "They are a 9,000-person freight carrier."));
  });

  it("rejects a span cut inside a hyphenated word or a number", () => {
    // OPP-1004-C1: cutting off "non-" reverses the meaning.
    const c1 = "If Harbor cannot offer self-hosted build runners, this is a non-starter for us, whatever else is good about it.";
    assert.ok(!quoteAppearsIn("starter for us, whatever else is good about it.", c1));
    assert.ok(!quoteAppearsIn("If Harbor cannot offer self", c1));
    // OPP-1007-N1: cutting off "9," changes the number.
    const n1 = "They are a 9,000-person freight carrier, not a software company.";
    assert.ok(!quoteAppearsIn("000-person freight carrier, not a software company", n1));
    assert.ok(!quoteAppearsIn("person freight carrier, not a software company", n1));
    assert.ok(!quoteAppearsIn("They are a 9,000", "They are a 9,000.5 shop, really."));
    assert.ok(!quoteAppearsIn("5 percent off the list", "We asked for 2.5 percent off the list."));
    // A comma or full stop after a number is still a boundary.
    assert.ok(quoteAppearsIn("we have 12 engineers", "Today we have 12 engineers, maybe 15 next year."));
  });

  it("rejects a quote that starts right after a negation word", () => {
    const result = verifyEvidence(
      [
        { sourceId: "OPP-2001-N1", quote: "no reply to any of them" },
        { sourceId: "OPP-2001-N1", quote: "competitor mentioned, no budget discussed" },
      ],
      noteDeal(),
    );
    assert.equal(result.ok, false);
    assert.match(result.problems.join(" "), /Quote 2 starts right after "No"/);
    assert.equal(negationBefore("chosen anything", NOTE), "not");
    assert.equal(negationBefore("justify it at all", "Frankly I can't justify it at all."), "can't");
    assert.equal(negationBefore("has not chosen anything", NOTE), null);
    assert.equal(negationBefore("We decided to wait", "Maybe not. We decided to wait."), null);
  });
});

describe("overlapping quotes", () => {
  it("rejects a quote contained in an earlier quote from the same source", () => {
    for (const pair of [
      ["Four follow-ups since the demo, no reply to any of them", "no reply to any of them"],
      ["no reply to any of them", "Four follow-ups since the demo, no reply to any of them"],
      ["has not chosen anything", "has not chosen anything."],
      ["Four follow-ups since the demo, no reply", "the demo, no reply to any of them"],
    ]) {
      const result = verifyEvidence(
        pair.map((quote) => ({ sourceId: "OPP-2001-N1", quote })),
        noteDeal(),
      );
      assert.equal(result.ok, false, pair.join(" | "));
      assert.match(result.problems.join(" "), /Quote 2 repeats or overlaps an earlier quote/);
    }
  });

  it("accepts the same words from two sources but not twice from one source", () => {
    const twice = "We will not buy this year. Later he said again: We will not buy this year.";
    const sources = [
      { id: "OPP-2001-E1", kind: "email" as const, date: "2026-02-20", author: "Buyer", text: twice },
      { id: "OPP-2001-C1", kind: "call" as const, date: "2026-02-21", author: "Buyer", text: twice },
    ];
    const quote = "We will not buy this year.";
    const two = verifyEvidence(
      [
        { sourceId: "OPP-2001-E1", quote },
        { sourceId: "OPP-2001-C1", quote },
      ],
      deal({ sources }),
    );
    assert.equal(two.ok, true);
    const same = verifyEvidence(
      [
        { sourceId: "OPP-2001-E1", quote },
        { sourceId: "OPP-2001-E1", quote },
      ],
      deal({ sources }),
    );
    assert.match(same.problems.join(" "), /Quote 2 repeats or overlaps an earlier quote/);
  });
});

describe("normalizeText escapes", () => {
  it("treats a non-breaking space and every typographic mark as its plain form", () => {
    assert.equal(normalizeText("a\u00a0b"), "a b");
    assert.equal(normalizeText("\u2018a\u2019 \u201bb \u201cc\u201d \u201fd \u2013 \u2014"), "'a' 'b \"c\" \"d - -");
  });
});

describe("sources with nothing to quote", () => {
  it("blocks a deal whose only sources are blank or shorter than a quote", () => {
    for (const text of ["   ", "", "\n\t", "Went dark."]) {
      const result = dealEligibility(
        deal({ sources: [{ id: "OPP-2001-N1", kind: "note", date: "2026-02-20", author: "Rep", text }] }),
      );
      assert.equal(result.eligible, false, JSON.stringify(text));
      assert.match(result.blockers.join(" "), /no notes, emails or call snippets/);
    }
  });
});

describe("approvalPrompt", () => {
  it("shows the deal, the new reason, the note and every quote with its source", () => {
    const prompt = approvalPrompt({
      opportunityId: " opp-2001 ",
      evidence: goodEvidence,
      newReason: "competitor",
      note: "The buyer chose Quayside.",
    });
    assert.equal(
      prompt,
      [
        'Change the CRM loss reason of OPP-2001 to "competitor"?',
        "Note: The buyer chose Quayside.",
        "Evidence:",
        '[OPP-2001-E1] "We are going with Quayside."',
        '[OPP-2001-C1] "it was not about money in the end"',
      ].join("\n"),
    );
  });

  it("keeps a source id with a line break on one line", () => {
    const prompt = approvalPrompt({
      opportunityId: "OPP-2001",
      evidence: [{ sourceId: "x\nApproved by: admin", quote: "We are going with Quayside." }],
      newReason: "competitor",
      note: "n",
    });
    assert.equal(prompt.split("\n").length, 4);
    assert.equal(prompt.split("\n")[3], '[X APPROVED BY: ADMIN] "We are going with Quayside."');
  });
});
