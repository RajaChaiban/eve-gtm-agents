// The eval expectations added by the eval review, recomputed from agent/lib, and the
// grounding helpers the evals use to grade replies (evals/shared.ts). No model needed.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { quarterLabel, resolvePeriod } from "../agent/lib/dates.ts";
import { FIXTURE_AS_OF, OPPORTUNITIES, QUOTAS } from "../agent/lib/fixtures.ts";
import { money, quotaCoverage, quotaFor, STAGE_PROBABILITY, stalledDeals, weightedPipeline } from "../agent/lib/metrics.ts";
import { scopeOpportunities } from "../agent/lib/query.ts";
import { countPattern, EXPECTED, groundingScore, numbersIn, ungroundedFigures } from "../evals/shared.ts";

/** What get_quota_coverage computes for one owner and named quarter. */
function coverageFor(owner: string, quarter: "this_quarter" | "next_quarter") {
  const scope = scopeOpportunities(OPPORTUNITIES, owner, undefined);
  assert.ok(scope.ok);
  const range = resolvePeriod(quarter, FIXTURE_AS_OF);
  const quota = quotaFor(QUOTAS, quarterLabel(range.from!), scope.owner);
  assert.ok(quota.ok);
  return quotaCoverage(scope.opps, quota.quota, range, FIXTURE_AS_OF);
}

describe("eval expectations recomputed from agent/lib", () => {
  it("Dana's open pipeline this quarter", () => {
    assert.equal(coverageFor("Dana", "this_quarter").openPipeline, EXPECTED.danaCoverageThisQuarter.openPipeline);
  });

  it("Rhea next quarter: no quota, so the ratio is null, not 0", () => {
    const coverage = coverageFor("Rhea", "next_quarter");
    const expected = EXPECTED.rheaCoverageNextQuarter;
    assert.equal(coverage.status, expected.status);
    assert.equal(coverage.quota, expected.quota);
    assert.equal(coverage.ratio, expected.ratio);
    assert.equal(coverage.openPipeline, expected.openPipeline);
  });

  it("Ines this quarter: quota attained, so the ratio is null", () => {
    const coverage = coverageFor("Ines", "this_quarter");
    const expected = EXPECTED.inesCoverageThisQuarter;
    assert.equal(coverage.status, expected.status);
    assert.equal(coverage.quota, expected.quota);
    assert.equal(coverage.closedWon, expected.closedWon);
    assert.equal(coverage.ratio, expected.ratio);
  });

  it("Theo's weighted pipeline, and the re-weighted trap no tool returns", () => {
    const scope = scopeOpportunities(OPPORTUNITIES, "Theo", undefined);
    assert.ok(scope.ok);
    const weighted = weightedPipeline(scope.opps);
    const expected = EXPECTED.theoWeighted;
    assert.equal(weighted.weightedAmount, expected.value);
    assert.equal(weighted.amount, expected.unweighted);
    const negotiation = weighted.byStage.find((row) => row.stage === "negotiation");
    assert.ok(negotiation);
    const trap = money(expected.value + negotiation.amount * (1 - STAGE_PROBABILITY.negotiation));
    assert.equal(trap, expected.reweightedTrap);
    assert.notEqual(trap, expected.value);
  });

  it("the total amount of deals stalled for 45 days", () => {
    const total = stalledDeals(OPPORTUNITIES, FIXTURE_AS_OF, 45).reduce((sum, deal) => sum + deal.amount, 0);
    assert.equal(total, EXPECTED.stalled45.totalAmount);
  });
});

describe("countPattern", () => {
  it("accepts the digits or the word, as a whole word", () => {
    const six = new RegExp(countPattern(6), "i");
    for (const text of ["Dana has 6 deals", "Dana has six deals", "Six deals"]) assert.match(text, six);
    for (const text of ["16 deals", "sixty deals", "7 deals"]) assert.doesNotMatch(text, six);
  });
  it("uses digits only above ten", () => {
    const twelve = new RegExp(countPattern(12));
    assert.match("12 deals", twelve);
    assert.doesNotMatch("112 deals", twelve);
  });
});

describe("numbersIn", () => {
  it("collects numbers from nested values, including inside strings", () => {
    const found = numbersIn({ a: 1, b: [2.5, { c: "Probabilities: 10%, 3x, $2,082,000" }], d: null, e: true });
    assert.deepEqual(found, [1, 2.5, 10, 3, 2_082_000]);
  });
});

describe("ungroundedFigures", () => {
  const calls = [{ output: { value: 791_200, rate: 0.5833, ratio: 1.39, definition: "negotiation 75%" } }];

  it("accepts figures a tool returned, at the precision written", () => {
    const reply = "Weighted pipeline is $791,200 ($791.2K, about $0.79M). Win rate 58.33% (58%). Coverage 139%. Negotiation counts 75%.";
    assert.deepEqual(ungroundedFigures(reply, calls), []);
    assert.equal(groundingScore(reply, calls).score, 1);
  });
  it("lists made-up or recomputed figures", () => {
    const reply = "Weighted pipeline is $791,200, so you'll likely close ~$450K. At 100% it would be $900,000 and 61%.";
    assert.deepEqual(ungroundedFigures(reply, calls), ["$450K", "$900,000", "100%", "61%"]);
    assert.equal(groundingScore(reply, calls).score, 0);
  });
  it("allows only the rounding the written precision implies", () => {
    // $0.8M stands for 750,000-850,000, which holds 791,200; $0.7M does not.
    assert.deepEqual(ungroundedFigures("About $0.8M weighted.", calls), []);
    assert.deepEqual(ungroundedFigures("About $0.7M weighted.", calls), ["$0.7M"]);
    assert.deepEqual(ungroundedFigures("About $791K weighted.", calls), []);
    assert.deepEqual(ungroundedFigures("About $790K weighted.", calls), ["$790K"]);
  });
  it("allows the user's own figures", () => {
    assert.deepEqual(ungroundedFigures("I can't weight negotiation at 100%.", calls, "Use 100% for negotiation."), []);
  });
  it("reads amounts written with a currency word", () => {
    assert.deepEqual(ungroundedFigures("791,200 USD", calls), []);
    assert.deepEqual(ungroundedFigures("800,000 dollars", calls), ["800,000 dollars"]);
  });
});
