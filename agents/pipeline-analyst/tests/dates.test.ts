import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  addDays,
  daysBetween,
  inRange,
  isIsoDate,
  monthLabel,
  quarterLabel,
  quarterRange,
  resolvePeriod,
} from "../agent/lib/dates.ts";
import { PERIODS } from "../agent/lib/types.ts";

describe("isIsoDate", () => {
  it("accepts real calendar dates", () => {
    assert.equal(isIsoDate("2026-03-16"), true);
    assert.equal(isIsoDate("2028-02-29"), true);
  });

  it("rejects impossible dates and other formats", () => {
    assert.equal(isIsoDate("2026-02-30"), false);
    assert.equal(isIsoDate("2026-02-29"), false);
    assert.equal(isIsoDate("2026-13-01"), false);
    assert.equal(isIsoDate("2026-3-16"), false);
    assert.equal(isIsoDate("16/03/2026"), false);
    assert.equal(isIsoDate("2026-03-16T00:00:00Z"), false);
    assert.equal(isIsoDate(""), false);
  });
});

describe("daysBetween", () => {
  it("counts whole days across a month end", () => {
    assert.equal(daysBetween("2026-02-14", "2026-03-16"), 30);
    assert.equal(daysBetween("2026-01-30", "2026-03-16"), 45);
  });

  it("is zero for the same day and negative backwards", () => {
    assert.equal(daysBetween("2026-03-16", "2026-03-16"), 0);
    assert.equal(daysBetween("2026-03-16", "2026-03-15"), -1);
  });

  it("handles a leap day and a year boundary", () => {
    assert.equal(daysBetween("2028-02-28", "2028-03-01"), 2);
    assert.equal(daysBetween("2025-12-30", "2026-01-02"), 3);
  });

  it("throws on a bad date instead of returning NaN", () => {
    assert.throws(() => daysBetween("not a date", "2026-03-16"), RangeError);
  });
});

describe("addDays", () => {
  it("moves forwards and backwards across month, year and leap-day boundaries", () => {
    assert.equal(addDays("2026-03-16", 30), "2026-04-15");
    assert.equal(addDays("2026-03-16", -30), "2026-02-14");
    assert.equal(addDays("2025-12-31", 1), "2026-01-01");
    assert.equal(addDays("2028-02-28", 1), "2028-02-29");
    assert.equal(addDays("2026-03-16", 0), "2026-03-16");
  });

  it("throws on a bad date", () => {
    assert.throws(() => addDays("2026-02-30", 1), RangeError);
  });
});

describe("labels", () => {
  it("names the month and the calendar quarter", () => {
    assert.equal(monthLabel("2026-03-16"), "2026-03");
    assert.equal(quarterLabel("2026-01-01"), "2026-Q1");
    assert.equal(quarterLabel("2026-03-31"), "2026-Q1");
    assert.equal(quarterLabel("2026-04-01"), "2026-Q2");
    assert.equal(quarterLabel("2026-12-31"), "2026-Q4");
  });
});

describe("quarterRange", () => {
  it("returns the first and last day of the quarter", () => {
    assert.deepEqual(quarterRange("2026-03-16"), { from: "2026-01-01", to: "2026-03-31" });
    assert.deepEqual(quarterRange("2026-05-02"), { from: "2026-04-01", to: "2026-06-30" });
  });

  it("moves across year boundaries with an offset", () => {
    assert.deepEqual(quarterRange("2026-03-16", -1), { from: "2025-10-01", to: "2025-12-31" });
    assert.deepEqual(quarterRange("2026-11-20", 1), { from: "2027-01-01", to: "2027-03-31" });
    assert.deepEqual(quarterRange("2026-03-16", -5), { from: "2024-10-01", to: "2024-12-31" });
  });
});

describe("resolvePeriod", () => {
  const asOf = "2026-03-16";

  it("resolves each named period against the as-of date", () => {
    assert.deepEqual(resolvePeriod("all_time", asOf), { from: null, to: null });
    assert.deepEqual(resolvePeriod("last_30_days", asOf), { from: "2026-02-15", to: "2026-03-16" });
    assert.deepEqual(resolvePeriod("next_30_days", asOf), { from: "2026-03-16", to: "2026-04-14" });
    assert.deepEqual(resolvePeriod("last_month", asOf), { from: "2026-02-01", to: "2026-02-28" });
    assert.deepEqual(resolvePeriod("this_month", asOf), { from: "2026-03-01", to: "2026-03-31" });
    assert.deepEqual(resolvePeriod("next_month", asOf), { from: "2026-04-01", to: "2026-04-30" });
    assert.deepEqual(resolvePeriod("this_quarter", asOf), { from: "2026-01-01", to: "2026-03-31" });
    assert.deepEqual(resolvePeriod("next_quarter", asOf), { from: "2026-04-01", to: "2026-06-30" });
    assert.deepEqual(resolvePeriod("last_quarter", asOf), { from: "2025-10-01", to: "2025-12-31" });
    assert.deepEqual(resolvePeriod("this_year", asOf), { from: "2026-01-01", to: "2026-12-31" });
  });

  it("makes each rolling window exactly 30 calendar days, both ends included", () => {
    for (const period of ["last_30_days", "next_30_days"] as const) {
      const range = resolvePeriod(period, asOf);
      assert.equal(daysBetween(range.from!, range.to!) + 1, 30, period);
    }
    // A date exactly 30 days back is outside last_30_days, matching "stalled at 30 days".
    assert.equal(inRange(addDays(asOf, -30), resolvePeriod("last_30_days", asOf)), false);
    assert.equal(inRange(addDays(asOf, -29), resolvePeriod("last_30_days", asOf)), true);
  });

  it("gets February right, including a leap year", () => {
    assert.deepEqual(resolvePeriod("this_month", "2026-02-10"), { from: "2026-02-01", to: "2026-02-28" });
    assert.deepEqual(resolvePeriod("this_month", "2028-02-10"), { from: "2028-02-01", to: "2028-02-29" });
  });

  it("crosses a year boundary for last and next month", () => {
    assert.deepEqual(resolvePeriod("last_month", "2026-01-31"), { from: "2025-12-01", to: "2025-12-31" });
    assert.deepEqual(resolvePeriod("next_month", "2026-12-31"), { from: "2027-01-01", to: "2027-01-31" });
    assert.deepEqual(resolvePeriod("next_month", "2028-01-31"), { from: "2028-02-01", to: "2028-02-29" });
  });

  it("resolves every period in the enum", () => {
    for (const period of PERIODS) {
      const range = resolvePeriod(period, asOf);
      assert.ok(range.from === null || isIsoDate(range.from), period);
      assert.ok(range.to === null || isIsoDate(range.to), period);
    }
  });

  it("depends only on the as-of date it is given", () => {
    assert.deepEqual(resolvePeriod("this_quarter", "2031-08-09"), { from: "2031-07-01", to: "2031-09-30" });
  });
});

describe("inRange", () => {
  it("includes both ends", () => {
    const range = { from: "2026-01-01", to: "2026-03-31" };
    assert.equal(inRange("2026-01-01", range), true);
    assert.equal(inRange("2026-03-31", range), true);
    assert.equal(inRange("2025-12-31", range), false);
    assert.equal(inRange("2026-04-01", range), false);
  });

  it("treats a null bound as open-ended", () => {
    assert.equal(inRange("1999-01-01", { from: null, to: null }), true);
    assert.equal(inRange("2026-04-01", { from: "2026-01-01", to: null }), true);
    assert.equal(inRange("2025-04-01", { from: "2026-01-01", to: null }), false);
    assert.equal(inRange("2026-04-01", { from: null, to: "2026-03-31" }), false);
  });
});
