import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { daysBetween, isIsoDate, quarterLabel, resolvePeriod } from "../agent/lib/dates.ts";
import { FIXTURE_AS_OF, OPPORTUNITIES, QUOTAS } from "../agent/lib/fixtures.ts";
import {
  isOpen,
  openPipeline,
  quotaCoverage,
  quotaFor,
  stalledDeals,
  weightedPipeline,
  winRate,
} from "../agent/lib/metrics.ts";
import { getPipelineDataProvider } from "../agent/lib/providers.ts";
import { ownersOf, resolveDateFilter, runQuery, scopeOpportunities } from "../agent/lib/query.ts";
import { SEGMENTS, STAGES } from "../agent/lib/types.ts";
import { amountPattern, AS_OF, EXPECTED, hasOwnerCounts, WIN_RATE_REPLY } from "../evals/shared.ts";

const provider = getPipelineDataProvider();
const thisQuarter = resolvePeriod("this_quarter", FIXTURE_AS_OF);
const byId = (id: string) => OPPORTUNITIES.find((opp) => opp.id === id)!;

describe("fixture provider", () => {
  it("returns the fixed as-of date, the opportunities and the quotas", async () => {
    assert.equal(await provider.asOfDate(), "2026-03-16");
    assert.equal((await provider.listOpportunities()).length, 40);
    assert.equal((await provider.listQuotas()).length, 8);
  });

  it("returns the same valid as-of date on every call", async () => {
    assert.equal(await provider.asOfDate(), await provider.asOfDate());
    assert.equal(isIsoDate(await provider.asOfDate()), true);
  });
});

describe("stalled and last-activity windows agree on the fixture", () => {
  const activeLast30 = runQuery(OPPORTUNITIES, {
    filters: { lastActivityDate: resolvePeriod("last_30_days", FIXTURE_AS_OF) },
    groupBy: "none",
    aggregate: "count",
    listRows: true,
    limit: 40,
  }).rows!.map((opp) => opp.id);

  it("never reports OPP-1026 (idle exactly 30 days) as both stalled at 30 and active in the last 30 days", () => {
    const stalled30 = stalledDeals(OPPORTUNITIES, FIXTURE_AS_OF, 30).map((deal) => deal.id);
    assert.ok(stalled30.includes("OPP-1026"));
    assert.ok(!activeLast30.includes("OPP-1026"));
  });

  it("puts no open deal in both lists", () => {
    const stalled30 = new Set(stalledDeals(OPPORTUNITIES, FIXTURE_AS_OF, 30).map((deal) => deal.id));
    assert.deepEqual(activeLast30.filter((id) => stalled30.has(id)), []);
  });

  it("lastActivityDate all_time leaves out the deals with no activity ever", () => {
    const check = resolveDateFilter("lastActivityDate", { period: "all_time" }, FIXTURE_AS_OF);
    assert.ok(check.ok);
    const anyActivity = runQuery(OPPORTUNITIES, {
      filters: { lastActivityDate: check.range },
      groupBy: "none",
      aggregate: "count",
      listRows: true,
      limit: 40,
    }).rows!.map((opp) => opp.id);
    for (const id of ["OPP-1033", "OPP-1038", "OPP-1040"]) assert.ok(!anyActivity.includes(id), id);
    assert.equal(anyActivity.length, OPPORTUNITIES.length - 3);
  });
});

describe("fixture data", () => {
  it("has unique ids", () => {
    assert.equal(new Set(OPPORTUNITIES.map((opp) => opp.id)).size, OPPORTUNITIES.length);
  });

  it("uses only .example domains", () => {
    for (const opp of OPPORTUNITIES) assert.match(opp.accountDomain, /^[a-z0-9-]+\.example$/, opp.id);
  });

  it("has valid stages, segments, amounts and dates on every record", () => {
    for (const opp of OPPORTUNITIES) {
      assert.ok((STAGES as readonly string[]).includes(opp.stage), opp.id);
      assert.ok((SEGMENTS as readonly string[]).includes(opp.segment), opp.id);
      assert.ok(Number.isInteger(opp.amount) && opp.amount >= 0, opp.id);
      assert.ok(isIsoDate(opp.createdDate) && isIsoDate(opp.closeDate), opp.id);
      assert.ok(opp.createdDate <= opp.closeDate, `${opp.id} closes before it was created`);
      assert.ok(opp.createdDate <= FIXTURE_AS_OF, `${opp.id} is created after the as-of date`);
      if (opp.lastActivityDate !== null) {
        assert.ok(isIsoDate(opp.lastActivityDate), opp.id);
        assert.ok(opp.lastActivityDate >= opp.createdDate, `${opp.id} has activity before it was created`);
        assert.ok(opp.lastActivityDate <= FIXTURE_AS_OF, `${opp.id} has activity after the as-of date`);
      }
    }
  });

  it("never has a closed deal that closes after the as-of date", () => {
    for (const opp of OPPORTUNITIES.filter((item) => !isOpen(item))) {
      assert.ok(opp.closeDate <= FIXTURE_AS_OF, opp.id);
    }
  });

  it("gives every quota to a known owner, once per quarter", () => {
    const owners = ownersOf(OPPORTUNITIES);
    const keys = QUOTAS.map((quota) => `${quota.owner}|${quota.quarter}`);
    assert.equal(new Set(keys).size, keys.length);
    for (const quota of QUOTAS) {
      assert.ok(owners.includes(quota.owner), quota.owner);
      assert.match(quota.quarter, /^\d{4}-Q[1-4]$/);
      assert.ok(quota.amount > 0);
    }
  });

  it("contains the edge cases its header comment promises", () => {
    assert.equal(byId("OPP-1011").amount, 0);
    assert.ok(isOpen(byId("OPP-1024")) && byId("OPP-1024").closeDate < FIXTURE_AS_OF);
    assert.equal(daysBetween(byId("OPP-1026").lastActivityDate!, FIXTURE_AS_OF), 30);
    assert.equal(daysBetween(byId("OPP-1031").lastActivityDate!, FIXTURE_AS_OF), 45);
    for (const id of ["OPP-1033", "OPP-1038", "OPP-1040"]) assert.equal(byId(id).lastActivityDate, null, id);
    assert.equal(byId("OPP-1037").createdDate, FIXTURE_AS_OF);
    assert.equal(byId("OPP-1040").account, byId("OPP-1001").account);
    assert.equal(quarterLabel(byId("OPP-1040").closeDate), "2026-Q3");
    assert.equal(Math.max(...OPPORTUNITIES.map((opp) => opp.amount)), byId("OPP-1028").amount);
  });

  it("covers every coverage status except covered", () => {
    const quarter = quarterLabel(FIXTURE_AS_OF);
    const status = (owner: string | null) => {
      const opps = owner === null ? OPPORTUNITIES : OPPORTUNITIES.filter((opp) => opp.owner === owner);
      const quota = quotaFor(QUOTAS, quarter, owner);
      assert.ok(quota.ok);
      return quotaCoverage(opps, quota.quota, thisQuarter, FIXTURE_AS_OF).status;
    };
    assert.equal(status("Ines Castellanos"), "quota_attained");
    assert.equal(status("Rhea Nakamura"), "no_quota");
    assert.equal(status("Dana Whitfield"), "under_covered");
    assert.equal(status(null), "under_covered");
  });
});

// The evals assert these numbers against a model's answer. Recompute each one
// here so a fixture or definition change cannot silently invalidate an eval.
describe("values the evals rely on", () => {
  it("as-of date and owners", () => {
    assert.equal(AS_OF, FIXTURE_AS_OF);
    assert.deepEqual([...EXPECTED.owners], ownersOf(OPPORTUNITIES));
  });

  it("open and weighted pipeline", () => {
    assert.deepEqual(openPipeline(OPPORTUNITIES), {
      amount: EXPECTED.openPipeline,
      dealCount: EXPECTED.openDealCount,
    });
    assert.equal(weightedPipeline(OPPORTUNITIES).weightedAmount, EXPECTED.weightedPipeline);
  });

  it("win rate this quarter, which is not the all-time rate", () => {
    assert.deepEqual(winRate(OPPORTUNITIES, thisQuarter), { ...EXPECTED.winRateThisQuarter });
    // The eval checks the quarter's rate in the reply; the all-time rate must not pass for it.
    const allTime = winRate(OPPORTUNITIES);
    assert.deepEqual([allTime.won, allTime.lost], [11, 6]);
    assert.doesNotMatch(`${(allTime.rate! * 100).toFixed(2)}%`, WIN_RATE_REPLY);
    assert.doesNotMatch(`${Math.round(allTime.rate! * 100)}%`, WIN_RATE_REPLY);
    for (const text of ["58.33%", "58.3 %", "58%"]) assert.match(text, WIN_RATE_REPLY);
  });

  it("Dana's coverage this quarter", () => {
    const scope = scopeOpportunities(OPPORTUNITIES, "Dana", undefined);
    assert.ok(scope.ok);
    const quota = quotaFor(QUOTAS, quarterLabel(FIXTURE_AS_OF), scope.owner);
    assert.ok(quota.ok);
    const coverage = quotaCoverage(scope.opps, quota.quota, thisQuarter, FIXTURE_AS_OF);
    const expected = EXPECTED.danaCoverageThisQuarter;
    assert.equal(coverage.status, expected.status);
    assert.equal(coverage.ratio, expected.ratio);
    assert.equal(coverage.quota, expected.quota);
    assert.equal(coverage.remainingQuota, expected.remainingQuota);
  });

  it("Theo's coverage this quarter counts his overdue deal and reports it", () => {
    const scope = scopeOpportunities(OPPORTUNITIES, "Lindqvist", undefined);
    assert.ok(scope.ok);
    const quota = quotaFor(QUOTAS, quarterLabel(FIXTURE_AS_OF), scope.owner);
    assert.ok(quota.ok);
    const coverage = quotaCoverage(scope.opps, quota.quota, thisQuarter, FIXTURE_AS_OF);
    assert.equal(coverage.openPipeline, 182_000);
    assert.equal(coverage.overdueAmount, byId("OPP-1024").amount);
    assert.equal(coverage.overdueDealCount, 1);
  });

  it("deals stalled for 45 days", () => {
    const deals = stalledDeals(OPPORTUNITIES, FIXTURE_AS_OF, 45);
    const accounts = deals.map((deal) => byId(deal.id).account);
    assert.equal(deals.length, EXPECTED.stalled45.dealCount);
    // Checked before deepEqual, which narrows the type of `accounts`.
    assert.ok(!accounts.includes(EXPECTED.stalled45.excludedAccount));
    assert.deepEqual(accounts, [...EXPECTED.stalled45.accounts]);
    const at30 = stalledDeals(OPPORTUNITIES, FIXTURE_AS_OF, 30).map((deal) => byId(deal.id).account);
    assert.ok(at30.includes(EXPECTED.stalled45.excludedAccount));
  });

  it("open enterprise deals by owner", () => {
    const result = runQuery(OPPORTUNITIES, {
      filters: { status: "open", segments: ["enterprise"] },
      groupBy: "owner",
      aggregate: "count",
    });
    assert.equal(result.matched, EXPECTED.openEnterpriseByOwner.matched);
    assert.deepEqual(Object.fromEntries(result.groups.map((group) => [group.key, group.value])), {
      ...EXPECTED.openEnterpriseByOwner.counts,
    });
    // The eval's output check: right on the real groups, wrong on any other breakdown.
    assert.equal(hasOwnerCounts(result, EXPECTED.openEnterpriseByOwner.counts), true);
    assert.equal(hasOwnerCounts({ groups: result.groups.slice(0, 1) }, EXPECTED.openEnterpriseByOwner.counts), false);
    assert.equal(hasOwnerCounts({ groups: [{ key: "Dana Whitfield", count: 7 }] }, { "Dana Whitfield": 6 }), false);
    assert.equal(hasOwnerCounts({ accepted: false }, EXPECTED.openEnterpriseByOwner.counts), false);
    assert.equal(hasOwnerCounts(null, EXPECTED.openEnterpriseByOwner.counts), false);
  });

  it("amountPattern accepts common digit groupings and rejects other numbers", () => {
    const pattern = amountPattern(2_082_000);
    for (const text of ["$2,082,000", "2082000 USD", "2 082 000"]) assert.match(text, pattern);
    for (const text of ["$12,082,000", "2,082,0001", "2,082"]) assert.doesNotMatch(text, pattern);
  });
});
