import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DEALS } from "../agent/lib/fixtures.ts";
import { getDealDataProvider } from "../agent/lib/providers.ts";
import { dealEligibility, LIMITS, validateCrmUpdate, validateFinding } from "../agent/lib/rules.ts";
import { LOSS_REASONS } from "../agent/lib/types.ts";
import { expectedFindings } from "../evals/shared.ts";

const provider = getDealDataProvider();

describe("fixture provider", () => {
  it("finds a deal by id, ignoring case and padding", async () => {
    const found = await provider.getDeal(" opp-1003 ");
    assert.equal(found?.account, "Marlowe Health Tech");
    assert.equal(found?.sources.length, 3);
  });

  it("returns null, not an error, for unknown or malformed ids", async () => {
    assert.equal(await provider.getDeal("OPP-9999"), null);
    assert.equal(await provider.getDeal("not an id"), null);
    assert.equal(await provider.getDeal(""), null);
  });
});

describe("fixture data", () => {
  it("has 8 to 15 deals with unique ids", () => {
    assert.ok(DEALS.length >= 8 && DEALS.length <= 15);
    assert.equal(new Set(DEALS.map((deal) => deal.id)).size, DEALS.length);
  });

  it("uses only .example domains, in deal records and in the text", () => {
    for (const deal of DEALS) {
      assert.match(deal.domain, /\.example$/);
      const text = deal.sources.map((source) => `${source.author} ${source.text}`).join(" ");
      for (const match of text.matchAll(/@([a-z0-9.-]+)/gi)) assert.match(match[1]!, /\.example$/);
    }
  });

  it("gives every source a unique id that starts with its deal id", () => {
    const ids = DEALS.flatMap((deal) => deal.sources.map((source) => source.id));
    assert.equal(new Set(ids).size, ids.length);
    for (const deal of DEALS) {
      for (const source of deal.sources) {
        assert.ok(source.id.startsWith(`${deal.id}-`), source.id);
        assert.match(source.date, /^\d{4}-\d{2}-\d{2}$/);
        assert.ok(source.text.trim().length >= LIMITS.minQuoteChars, source.id);
      }
    }
  });

  it("has a CRM loss reason exactly on the closed-lost deals", () => {
    for (const deal of DEALS) {
      assert.equal(deal.crmLossReason !== null, deal.stage === "closed_lost", deal.id);
      assert.equal(deal.closedOn === null, deal.stage === "open", deal.id);
    }
  });

  it("covers the edge cases the agent must handle", () => {
    const blocked = DEALS.filter((deal) => !dealEligibility(deal).eligible).map((deal) => deal.id);
    assert.deepEqual(blocked, ["OPP-1008", "OPP-1009", "OPP-1010"]);
    assert.ok(DEALS.some((deal) => deal.crmLossReason === "other"));
    assert.ok(DEALS.some((deal) => deal.stage === "closed_lost" && deal.sources.length === 1));
    assert.ok(DEALS.some((deal) => deal.sources.some((source) => /[’“\n]/.test(source.text))));
  });
});

// evals/shared.ts holds what a careful reader should conclude about each
// eligible deal, with quotes. These tests prove that those answers pass the
// rules, so an eval can only fail on the model's judgment, not on the fixtures.
describe("expected findings", () => {
  it("cover every eligible deal and every reason in the fixed list", () => {
    const eligible = DEALS.filter((deal) => dealEligibility(deal).eligible).map((deal) => deal.id);
    assert.deepEqual(Object.keys(expectedFindings).sort(), eligible.sort());
    const reasons = new Set(Object.values(expectedFindings).map((expected) => expected.primaryReason));
    assert.deepEqual([...reasons].sort(), [...LOSS_REASONS].sort());
  });

  it("are accepted by validateFinding with their quotes", async () => {
    for (const [id, expected] of Object.entries(expectedFindings)) {
      const deal = await provider.getDeal(id);
      assert.ok(deal, id);
      const check = validateFinding(
        {
          evidence: expected.evidence,
          primaryReason: expected.primaryReason,
          agreesWithCrm: expected.agreesWithCrm,
          lesson: "A lesson.",
        },
        deal,
      );
      assert.deepEqual(
        check,
        { ok: true, agreesWithCrm: expected.agreesWithCrm, writeBackNeeded: !expected.agreesWithCrm },
        id,
      );
    }
  });

  it("allow a CRM update exactly when they disagree with the CRM", async () => {
    for (const [id, expected] of Object.entries(expectedFindings)) {
      const deal = await provider.getDeal(id);
      assert.ok(deal, id);
      const check = validateCrmUpdate(deal, expected.evidence, expected.primaryReason);
      assert.equal(check.ok, !expected.agreesWithCrm, id);
    }
  });
});
