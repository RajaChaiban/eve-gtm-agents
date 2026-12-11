import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  COVERAGE_TARGET,
  isOpen,
  METRIC_DEFINITIONS,
  openPipeline,
  quotaCoverage,
  quotaFor,
  STAGE_PROBABILITY,
  STALLED_DEFAULT_DAYS,
  stalledDeals,
  validateStalledDays,
  weightedPipeline,
  winRate,
} from "../agent/lib/metrics.ts";
import { STAGES } from "../agent/lib/types.ts";
import type { Quota } from "../agent/lib/types.ts";
import { opp } from "./helpers.ts";

const Q1 = { from: "2026-01-01", to: "2026-03-31" };
const AS_OF = "2026-03-16";

describe("isOpen", () => {
  it("is true for the four open stages and false for closed ones", () => {
    const open = STAGES.filter((stage) => isOpen(opp({ stage })));
    assert.deepEqual(open, ["prospecting", "discovery", "proposal", "negotiation"]);
  });
});

describe("STAGE_PROBABILITY", () => {
  it("has a probability from 0 to 1 for every stage, rising through the open stages", () => {
    for (const stage of STAGES) {
      assert.ok(STAGE_PROBABILITY[stage] >= 0 && STAGE_PROBABILITY[stage] <= 1, stage);
    }
    assert.ok(STAGE_PROBABILITY.prospecting < STAGE_PROBABILITY.discovery);
    assert.ok(STAGE_PROBABILITY.discovery < STAGE_PROBABILITY.proposal);
    assert.ok(STAGE_PROBABILITY.proposal < STAGE_PROBABILITY.negotiation);
    assert.equal(STAGE_PROBABILITY.closed_won, 1);
    assert.equal(STAGE_PROBABILITY.closed_lost, 0);
  });
});

describe("METRIC_DEFINITIONS", () => {
  it("quotes the numbers the code actually uses", () => {
    const percent = (value: number) => `${Math.round(value * 100)}%`;
    for (const stage of ["prospecting", "discovery", "proposal", "negotiation"] as const) {
      assert.ok(
        METRIC_DEFINITIONS.weighted_pipeline.includes(`${stage} ${percent(STAGE_PROBABILITY[stage])}`),
        stage,
      );
    }
    assert.ok(METRIC_DEFINITIONS.quota_coverage.includes(`${COVERAGE_TARGET}x`));
    assert.ok(METRIC_DEFINITIONS.stalled_deals.includes(`defaults to ${STALLED_DEFAULT_DAYS}`));
  });
});

describe("openPipeline", () => {
  const opps = [
    opp({ stage: "prospecting", amount: 10_000, closeDate: "2026-03-31" }),
    opp({ stage: "negotiation", amount: 40_000, closeDate: "2026-04-01" }),
    opp({ stage: "closed_won", amount: 500_000 }),
    opp({ stage: "closed_lost", amount: 700_000 }),
  ];

  it("sums open stages only", () => {
    assert.deepEqual(openPipeline(opps), { amount: 50_000, dealCount: 2 });
  });

  it("narrows by expected close date, inclusive", () => {
    assert.deepEqual(openPipeline(opps, Q1), { amount: 10_000, dealCount: 1 });
  });

  it("is zero, not an error, for no opportunities", () => {
    assert.deepEqual(openPipeline([]), { amount: 0, dealCount: 0 });
  });
});

describe("weightedPipeline", () => {
  const opps = [
    opp({ stage: "prospecting", amount: 100_000 }),
    opp({ stage: "discovery", amount: 100_000 }),
    opp({ stage: "proposal", amount: 100_000 }),
    opp({ stage: "negotiation", amount: 100_000, closeDate: "2026-05-01" }),
    opp({ stage: "closed_won", amount: 999_000 }),
    opp({ stage: "closed_lost", amount: 999_000 }),
  ];

  it("multiplies each open amount by its stage probability", () => {
    const result = weightedPipeline(opps);
    assert.equal(result.amount, 400_000);
    assert.equal(result.weightedAmount, 160_000);
    assert.equal(result.dealCount, 4);
    assert.deepEqual(
      result.byStage.map((row) => [row.stage, row.dealCount, row.weightedAmount]),
      [
        ["prospecting", 1, 10_000],
        ["discovery", 1, 25_000],
        ["proposal", 1, 50_000],
        ["negotiation", 1, 75_000],
      ],
    );
  });

  it("narrows by close date and keeps empty stages as zero rows", () => {
    const result = weightedPipeline(opps, Q1);
    assert.equal(result.weightedAmount, 85_000);
    assert.equal(result.byStage.find((row) => row.stage === "negotiation")?.dealCount, 0);
  });

  it("rounds to cents", () => {
    assert.equal(weightedPipeline([opp({ stage: "prospecting", amount: 33_333 })]).weightedAmount, 3333.3);
  });
});

describe("winRate", () => {
  it("is won / (won + lost) by count, ignoring open deals and amounts", () => {
    const opps = [
      opp({ stage: "closed_won", amount: 1 }),
      opp({ stage: "closed_lost", amount: 900_000 }),
      opp({ stage: "closed_lost", amount: 900_000 }),
      opp({ stage: "negotiation" }),
    ];
    assert.deepEqual(winRate(opps), { rate: 0.3333, won: 1, lost: 2, zeroAmountLost: 0 });
  });

  it("narrows by actual close date", () => {
    const opps = [
      opp({ stage: "closed_won", closeDate: "2026-02-01" }),
      opp({ stage: "closed_lost", closeDate: "2025-12-31" }),
    ];
    assert.deepEqual(winRate(opps, Q1), { rate: 1, won: 1, lost: 0, zeroAmountLost: 0 });
  });

  it("is null, not zero, when nothing closed", () => {
    assert.deepEqual(winRate([opp({ stage: "proposal" })]), { rate: null, won: 0, lost: 0, zeroAmountLost: 0 });
    assert.deepEqual(winRate([]), { rate: null, won: 0, lost: 0, zeroAmountLost: 0 });
  });

  it("counts a zero-amount lost deal as a loss, reports how many there were, and says so", () => {
    const opps = [
      opp({ stage: "closed_lost", amount: 0 }),
      opp({ stage: "closed_lost", amount: 50 }),
      opp({ stage: "closed_won", amount: 0 }),
    ];
    assert.deepEqual(winRate(opps), { rate: 0.3333, won: 1, lost: 2, zeroAmountLost: 1 });
    assert.match(METRIC_DEFINITIONS.win_rate, /zero-amount/);
    assert.match(METRIC_DEFINITIONS.win_rate, /zeroAmountLost/);
  });
});

describe("validateStalledDays", () => {
  it("accepts whole numbers from 1 to 365", () => {
    assert.deepEqual(validateStalledDays(1), { ok: true });
    assert.deepEqual(validateStalledDays(365), { ok: true });
  });

  it("rejects zero, negatives, fractions and very large values", () => {
    for (const days of [0, -5, 2.5, 366, Number.NaN]) assert.equal(validateStalledDays(days).ok, false, String(days));
  });
});

describe("stalledDeals", () => {
  it("includes a deal idle for exactly N days and excludes N minus one", () => {
    const exactly = opp({ lastActivityDate: "2026-02-14" }); // 30 days
    const justUnder = opp({ lastActivityDate: "2026-02-15" }); // 29 days
    const result = stalledDeals([exactly, justUnder], AS_OF, 30);
    assert.deepEqual(result.map((deal) => deal.id), [exactly.id]);
    assert.equal(result[0]!.daysSinceActivity, 30);
  });

  it("measures from the created date when no activity was ever logged", () => {
    const never = opp({ lastActivityDate: null, createdDate: "2026-01-05" });
    const [deal] = stalledDeals([never], AS_OF, 30);
    assert.equal(deal!.daysSinceActivity, 70);
    assert.equal(deal!.usedCreatedDate, true);
    assert.equal(deal!.lastActivityDate, null);
  });

  it("ignores closed deals however old", () => {
    const closed = [
      opp({ stage: "closed_won", lastActivityDate: "2025-01-01" }),
      opp({ stage: "closed_lost", lastActivityDate: "2025-01-01" }),
    ];
    assert.deepEqual(stalledDeals(closed, AS_OF, 30), []);
  });

  it("sorts longest idle first, then larger amount", () => {
    const a = opp({ lastActivityDate: "2026-01-01", amount: 10 });
    const b = opp({ lastActivityDate: "2025-12-01", amount: 10 });
    const c = opp({ lastActivityDate: "2026-01-01", amount: 99 });
    assert.deepEqual(stalledDeals([a, b, c], AS_OF, 30).map((deal) => deal.id), [b.id, c.id, a.id]);
  });

  it("flags an expected close date that has already passed", () => {
    const overdue = opp({ lastActivityDate: "2026-02-03", closeDate: "2026-02-27" });
    const onTheDay = opp({ lastActivityDate: "2026-02-03", closeDate: AS_OF });
    const result = stalledDeals([overdue, onTheDay], AS_OF, 30);
    assert.equal(result.find((deal) => deal.id === overdue.id)?.closeDatePassed, true);
    assert.equal(result.find((deal) => deal.id === onTheDay.id)?.closeDatePassed, false);
  });

  it("uses only the as-of date it is given, never the system clock", () => {
    const deal = opp({ lastActivityDate: "2026-03-10" });
    assert.equal(stalledDeals([deal], "2026-03-16", 30).length, 0);
    assert.equal(stalledDeals([deal], "2026-04-09", 30).length, 1);
  });

  it("throws on an invalid N", () => {
    assert.throws(() => stalledDeals([], AS_OF, 0), RangeError);
  });
});

describe("quotaCoverage", () => {
  const opps = [
    opp({ stage: "closed_won", amount: 100_000, closeDate: "2026-02-01" }),
    opp({ stage: "closed_won", amount: 500_000, closeDate: "2025-12-15" }), // earlier quarter
    opp({ stage: "closed_lost", amount: 300_000, closeDate: "2026-02-01" }),
    opp({ stage: "negotiation", amount: 240_000, closeDate: "2026-03-31" }),
    opp({ stage: "discovery", amount: 900_000, closeDate: "2026-04-01" }), // next quarter
  ];

  it("divides in-quarter open pipeline by quota minus in-quarter closed-won", () => {
    assert.deepEqual(quotaCoverage(opps, 400_000, Q1, AS_OF), {
      status: "under_covered",
      quota: 400_000,
      closedWon: 100_000,
      remainingQuota: 300_000,
      openPipeline: 240_000,
      openDealCount: 1,
      overdueAmount: 0,
      overdueDealCount: 0,
      ratio: 0.8,
      target: COVERAGE_TARGET,
    });
  });

  it("is covered at exactly the target multiple", () => {
    const result = quotaCoverage(opps, 180_000, Q1, AS_OF); // remaining 80,000; 240,000 / 80,000 = 3
    assert.equal(result.ratio, 3);
    assert.equal(result.status, "covered");
  });

  it("decides the status from the exact ratio, not the rounded one", () => {
    // 299,600 / 100,000 = 2.996: below the 3x target although it rounds to 3.00.
    const justUnder = quotaCoverage([opp({ stage: "proposal", amount: 299_600 })], 100_000, Q1, AS_OF);
    assert.equal(justUnder.status, "under_covered");
    assert.equal(justUnder.ratio, 2.99);
    const exact = quotaCoverage([opp({ stage: "proposal", amount: 300_000 })], 100_000, Q1, AS_OF);
    assert.equal(exact.status, "covered");
    assert.equal(exact.ratio, 3);
    const nearly = quotaCoverage([opp({ stage: "proposal", amount: 2_999_999 })], 1_000_000, Q1, AS_OF);
    assert.equal(nearly.status, "under_covered");
    assert.equal(nearly.ratio, 2.99);
  });

  it("reports quota_attained with a null ratio when closed-won meets or passes quota", () => {
    for (const quota of [100_000, 60_000]) {
      const result = quotaCoverage(opps, quota, Q1, AS_OF);
      assert.equal(result.status, "quota_attained");
      assert.equal(result.remainingQuota, 0);
      assert.equal(result.ratio, null);
    }
  });

  it("reports no_quota with a null ratio when no quota is set", () => {
    for (const quota of [null, 0]) {
      const result = quotaCoverage(opps, quota, Q1, AS_OF);
      assert.equal(result.status, "no_quota");
      assert.equal(result.quota, null);
      assert.equal(result.ratio, null);
      assert.equal(result.openPipeline, 240_000);
    }
  });

  it("is under_covered with ratio 0 when there is quota left and no pipeline", () => {
    const result = quotaCoverage([], 100_000, Q1, AS_OF);
    assert.equal(result.ratio, 0);
    assert.equal(result.status, "under_covered");
  });

  it("is exact in cents and cuts the ratio instead of rounding it", () => {
    // 0.3 / 0.1 is exactly 3 in cents, although 3 * 0.1 is 0.30000000000000004 in floating point.
    const cents = quotaCoverage([opp({ stage: "proposal", amount: 0.3 })], 0.1, Q1, AS_OF);
    assert.equal(cents.status, "covered");
    assert.equal(cents.ratio, 3);
    // 29 / 100 = 0.29, which a naive floor of 0.29 * 100 would turn into 0.28.
    assert.equal(quotaCoverage([opp({ stage: "proposal", amount: 29 })], 100, Q1, AS_OF).ratio, 0.29);
    // 199 / 100 = 1.99; 1.999 is cut to 1.99, not rounded to 2.
    assert.equal(quotaCoverage([opp({ stage: "proposal", amount: 1_999 })], 1_000, Q1, AS_OF).ratio, 1.99);
  });

  it("still counts open deals past their expected close date, and reports them as overdue", () => {
    const result = quotaCoverage(
      [
        opp({ stage: "proposal", amount: 72_000, closeDate: "2026-02-27" }), // passed
        opp({ stage: "proposal", amount: 10_000, closeDate: AS_OF }), // due today: not overdue
        opp({ stage: "negotiation", amount: 110_000, closeDate: "2026-03-24" }),
        opp({ stage: "closed_lost", amount: 999_000, closeDate: "2026-02-01" }),
        opp({ stage: "proposal", amount: 500_000, closeDate: "2025-12-01" }), // passed, but another quarter
      ],
      350_000,
      Q1,
      AS_OF,
    );
    assert.equal(result.openPipeline, 192_000);
    assert.equal(result.openDealCount, 3);
    assert.equal(result.overdueAmount, 72_000);
    assert.equal(result.overdueDealCount, 1);
    assert.match(METRIC_DEFINITIONS.quota_coverage, /overdue/);
  });
});

describe("quotaFor", () => {
  const quotas: Quota[] = [
    { owner: "A", quarter: "2026-Q1", amount: 100 },
    { owner: "B", quarter: "2026-Q1", amount: 250 },
    { owner: "A", quarter: "2026-Q2", amount: 400 },
  ];

  it("returns one owner's quota for the quarter", () => {
    assert.deepEqual(quotaFor(quotas, "2026-Q1", "A"), { ok: true, quota: 100 });
    assert.deepEqual(quotaFor(quotas, "2026-Q2", "A"), { ok: true, quota: 400 });
  });

  it("sums every owner for the team", () => {
    assert.deepEqual(quotaFor(quotas, "2026-Q1", null), { ok: true, quota: 350 });
  });

  it("is null when no quota is set", () => {
    assert.deepEqual(quotaFor(quotas, "2026-Q2", "B"), { ok: true, quota: null });
    assert.deepEqual(quotaFor(quotas, "2027-Q1", null), { ok: true, quota: null });
  });

  it("refuses two rows for the same owner and quarter instead of adding them up", () => {
    const repeated: Quota[] = [...quotas, { owner: "A", quarter: "2026-Q1", amount: 100 }];
    for (const owner of ["A", null]) {
      const check = quotaFor(repeated, "2026-Q1", owner);
      assert.ok(!check.ok);
      assert.match(check.problem, /more than one 2026-Q1 row for A/);
    }
    assert.deepEqual(quotaFor(repeated, "2026-Q1", "B"), { ok: true, quota: 250 });
    assert.deepEqual(quotaFor(repeated, "2026-Q2", "A"), { ok: true, quota: 400 });
  });
});
