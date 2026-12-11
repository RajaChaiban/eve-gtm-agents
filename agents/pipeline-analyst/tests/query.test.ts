import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  aggregate,
  applyFilters,
  clampLimit,
  explicitRange,
  groupKey,
  ownersOf,
  querySpecProblem,
  resolveDateFilter,
  resolveOwner,
  resolveOwners,
  ROW_LIMIT_DEFAULT,
  ROW_LIMIT_MAX,
  runQuery,
  scopeOpportunities,
  sortRows,
} from "../agent/lib/query.ts";
import { opp } from "./helpers.ts";

const OWNERS = ["Dana Whitfield", "Dana Okoro", "Theo Lindqvist"];

const a = opp({
  owner: "Dana Whitfield",
  stage: "proposal",
  amount: 100,
  segment: "enterprise",
  createdDate: "2026-01-10",
  closeDate: "2026-03-20",
  lastActivityDate: "2026-03-01",
});
const b = opp({
  owner: "Theo Lindqvist",
  stage: "negotiation",
  amount: 300,
  segment: "mid_market",
  createdDate: "2026-02-10",
  closeDate: "2026-04-15",
  lastActivityDate: null,
});
const c = opp({
  owner: "Theo Lindqvist",
  stage: "closed_won",
  amount: 200,
  segment: "mid_market",
  createdDate: "2025-11-01",
  closeDate: "2026-02-10",
  lastActivityDate: "2026-02-10",
});
const d = opp({
  owner: "Dana Whitfield",
  stage: "closed_lost",
  amount: 0,
  segment: "smb",
  createdDate: "2025-12-01",
  closeDate: "2025-12-20",
  lastActivityDate: "2025-12-20",
});
const ALL = [a, b, c, d];
const ids = (rows: readonly { id: string }[]) => rows.map((row) => row.id);

describe("resolveOwner", () => {
  it("matches a full name ignoring case and extra spaces", () => {
    assert.equal(resolveOwner("  theo   LINDQVIST ", OWNERS), "Theo Lindqvist");
  });

  it("matches a first name only when it is unique", () => {
    assert.equal(resolveOwner("Theo", OWNERS), "Theo Lindqvist");
    assert.equal(resolveOwner("Dana", OWNERS), null);
  });

  it("matches a last name only when it is unique", () => {
    assert.equal(resolveOwner("whitfield", OWNERS), "Dana Whitfield");
    assert.equal(resolveOwner("Okoro", OWNERS), "Dana Okoro");
    assert.equal(resolveOwner("Lee", ["Ann Lee", "Lee Park"]), null);
    assert.equal(resolveOwner("Lee", ["Ann Lee", "Bo Lee"]), null);
  });

  it("returns null for an unknown, abbreviated or empty name", () => {
    assert.equal(resolveOwner("Priyanka", OWNERS), null);
    assert.equal(resolveOwner("Dana W.", OWNERS), null);
    assert.equal(resolveOwner("   ", OWNERS), null);
  });
});

describe("resolveOwners", () => {
  it("returns canonical names without duplicates", () => {
    assert.deepEqual(resolveOwners(["theo", "Theo Lindqvist"], OWNERS), { ok: true, owners: ["Theo Lindqvist"] });
    assert.deepEqual(resolveOwners([], OWNERS), { ok: true, owners: [] });
  });

  it("reports every name that did not resolve", () => {
    assert.deepEqual(resolveOwners(["theo", "Dana", "Nobody"], OWNERS), { ok: false, unknown: ["Dana", "Nobody"] });
  });
});

describe("ownersOf", () => {
  it("lists distinct owners in sorted order", () => {
    assert.deepEqual(ownersOf(ALL), ["Dana Whitfield", "Theo Lindqvist"]);
  });
});

describe("explicitRange", () => {
  it("is undefined when no bound is given", () => {
    assert.deepEqual(explicitRange("Close date"), { ok: true, range: undefined });
  });

  it("builds a one-sided or two-sided range", () => {
    assert.deepEqual(explicitRange("Close date", "2026-01-01"), { ok: true, range: { from: "2026-01-01", to: null } });
    assert.deepEqual(explicitRange("Close date", "2026-01-01", "2026-01-01"), {
      ok: true,
      range: { from: "2026-01-01", to: "2026-01-01" },
    });
  });

  it("rejects an impossible date and a reversed range", () => {
    assert.equal(explicitRange("Close date", "2026-02-30").ok, false);
    assert.equal(explicitRange("Close date", "2026-03-01", "2026-02-01").ok, false);
  });
});

describe("resolveDateFilter", () => {
  const asOf = "2026-03-16";

  it("is no filter when absent", () => {
    assert.deepEqual(resolveDateFilter("closeDate", undefined, asOf), { ok: true, range: undefined });
  });

  it("makes all_time an open-ended range, so a last-activity filter still drops never-active deals", () => {
    const check = resolveDateFilter("lastActivityDate", { period: "all_time" }, asOf);
    assert.deepEqual(check, { ok: true, range: { from: null, to: null } });
    assert.ok(check.ok);
    // b has no activity ever: all_time must not let it through.
    assert.deepEqual(ids(applyFilters(ALL, { lastActivityDate: check.range })), [a.id, c.id, d.id]);
  });

  it("resolves a named period against the as-of date", () => {
    assert.deepEqual(resolveDateFilter("closeDate", { period: "next_30_days" }, asOf), {
      ok: true,
      range: { from: "2026-03-16", to: "2026-04-14" },
    });
  });

  it("takes explicit bounds, one-sided or two-sided", () => {
    assert.deepEqual(resolveDateFilter("createdDate", { from: "2026-01-01" }, asOf), {
      ok: true,
      range: { from: "2026-01-01", to: null },
    });
    assert.deepEqual(resolveDateFilter("createdDate", { from: "2026-01-01", to: "2026-01-31" }, asOf), {
      ok: true,
      range: { from: "2026-01-01", to: "2026-01-31" },
    });
  });

  it("refuses a period with bounds, an empty filter, a bad date and a reversed range", () => {
    const bad = [
      { period: "this_month", from: "2026-01-01" },
      {},
      { from: "2026-02-30" },
      { from: "2026-03-01", to: "2026-02-01" },
    ] as const;
    for (const filter of bad) {
      const check = resolveDateFilter("closeDate", filter, asOf);
      assert.ok(!check.ok, JSON.stringify(filter));
      assert.match(check.problem, /^closeDate: /);
    }
  });
});

describe("applyFilters", () => {
  it("returns everything for no filters", () => {
    assert.deepEqual(ids(applyFilters(ALL, {})), ids(ALL));
  });

  it("filters by status", () => {
    assert.deepEqual(ids(applyFilters(ALL, { status: "open" })), [a.id, b.id]);
    assert.deepEqual(ids(applyFilters(ALL, { status: "closed" })), [c.id, d.id]);
    assert.deepEqual(ids(applyFilters(ALL, { status: "won" })), [c.id]);
    assert.deepEqual(ids(applyFilters(ALL, { status: "lost" })), [d.id]);
    assert.deepEqual(ids(applyFilters(ALL, { status: "any" })), ids(ALL));
  });

  it("treats values in one list as alternatives and an empty list as no filter", () => {
    assert.deepEqual(ids(applyFilters(ALL, { stages: ["proposal", "closed_won"] })), [a.id, c.id]);
    assert.deepEqual(ids(applyFilters(ALL, { segments: ["smb", "enterprise"] })), [a.id, d.id]);
    assert.deepEqual(ids(applyFilters(ALL, { owners: [], stages: [], segments: [] })), ids(ALL));
  });

  it("requires every set filter to match", () => {
    assert.deepEqual(ids(applyFilters(ALL, { status: "open", owners: ["Theo Lindqvist"] })), [b.id]);
    assert.deepEqual(applyFilters(ALL, { status: "won", owners: ["Dana Whitfield"] }), []);
  });

  it("filters by close and created date ranges, inclusive", () => {
    assert.deepEqual(ids(applyFilters(ALL, { closeDate: { from: "2026-02-10", to: "2026-03-20" } })), [a.id, c.id]);
    assert.deepEqual(ids(applyFilters(ALL, { createdDate: { from: "2026-01-01", to: null } })), [a.id, b.id]);
  });

  it("filters by last activity date, never matching a deal with no activity", () => {
    assert.deepEqual(ids(applyFilters(ALL, { lastActivityDate: { from: "2026-02-10", to: "2026-03-01" } })), [
      a.id,
      c.id,
    ]);
    // b has no activity: even an open-ended range leaves it out.
    assert.deepEqual(ids(applyFilters(ALL, { lastActivityDate: { from: null, to: null } })), [a.id, c.id, d.id]);
  });

  it("filters by amount bounds, inclusive, keeping zero when asked", () => {
    assert.deepEqual(ids(applyFilters(ALL, { minAmount: 200 })), [b.id, c.id]);
    assert.deepEqual(ids(applyFilters(ALL, { maxAmount: 100 })), [a.id, d.id]);
    assert.deepEqual(ids(applyFilters(ALL, { minAmount: 0, maxAmount: 0 })), [d.id]);
  });
});

describe("groupKey", () => {
  it("returns the key for each group-by", () => {
    assert.equal(groupKey(a, "none"), "all");
    assert.equal(groupKey(a, "stage"), "proposal");
    assert.equal(groupKey(a, "owner"), "Dana Whitfield");
    assert.equal(groupKey(a, "segment"), "enterprise");
    assert.equal(groupKey(a, "close_month"), "2026-03");
    assert.equal(groupKey(b, "close_quarter"), "2026-Q2");
  });
});

describe("aggregate", () => {
  it("computes each aggregate", () => {
    assert.equal(aggregate(ALL, "count"), 4);
    assert.equal(aggregate(ALL, "sum_amount"), 600);
    assert.equal(aggregate(ALL, "avg_amount"), 150);
    assert.equal(aggregate(ALL, "min_amount"), 0);
    assert.equal(aggregate(ALL, "max_amount"), 300);
  });

  it("gives 0 for count and sum over nothing, and null for avg, min and max", () => {
    assert.equal(aggregate([], "count"), 0);
    assert.equal(aggregate([], "sum_amount"), 0);
    assert.equal(aggregate([], "avg_amount"), null);
    assert.equal(aggregate([], "min_amount"), null);
    assert.equal(aggregate([], "max_amount"), null);
  });

  it("rounds a sum to cents, like the metric functions do", () => {
    assert.equal(aggregate([opp({ amount: 0.1 }), opp({ amount: 0.2 })], "sum_amount"), 0.3);
  });

  it("rounds min and max to cents", () => {
    const noisy = [opp({ amount: 0.1 + 0.2 }), opp({ amount: 0.1 + 0.2 })];
    assert.equal(aggregate(noisy, "min_amount"), 0.3);
    assert.equal(aggregate(noisy, "max_amount"), 0.3);
  });

  it("rounds an average to cents", () => {
    assert.equal(aggregate([opp({ amount: 100 }), opp({ amount: 100 }), opp({ amount: 101 })], "avg_amount"), 100.33);
  });
});

describe("querySpecProblem", () => {
  const spec = { groupBy: "none", aggregate: "count" } as const;

  it("accepts a plain query and filters that can match together", () => {
    assert.equal(querySpecProblem({ ...spec, filters: {} }), null);
    assert.equal(querySpecProblem({ ...spec, filters: { status: "open", stages: ["proposal"] } }), null);
    assert.equal(querySpecProblem({ ...spec, filters: { status: "any", stages: ["closed_won"] } }), null);
    assert.equal(querySpecProblem({ ...spec, filters: { status: "closed", stages: [] } }), null);
    // One of the two stages is open, so the query can match.
    assert.equal(querySpecProblem({ ...spec, filters: { status: "open", stages: ["proposal", "closed_won"] } }), null);
    assert.equal(querySpecProblem({ ...spec, filters: { minAmount: 5, maxAmount: 5 } }), null);
    assert.equal(querySpecProblem({ ...spec, filters: {}, listRows: true, sortBy: "amount_desc", limit: 3 }), null);
  });

  it("refuses a status and stages that exclude each other, and lists the stages that fit", () => {
    const problem = querySpecProblem({ ...spec, filters: { status: "open", stages: ["closed_won"] } });
    assert.match(problem!, /exclude each other/);
    assert.match(problem!, /prospecting, discovery, proposal, negotiation/);
    assert.notEqual(querySpecProblem({ ...spec, filters: { status: "won", stages: ["closed_lost"] } }), null);
    assert.notEqual(querySpecProblem({ ...spec, filters: { status: "closed", stages: ["proposal"] } }), null);
  });

  it("refuses a minimum amount above the maximum", () => {
    assert.match(querySpecProblem({ ...spec, filters: { minAmount: 10, maxAmount: 5 } })!, /minAmount/);
  });

  it("refuses sortBy or limit without listRows, instead of ignoring them", () => {
    assert.match(querySpecProblem({ ...spec, filters: {}, sortBy: "amount_desc" })!, /listRows/);
    assert.match(querySpecProblem({ ...spec, filters: {}, limit: 5 })!, /listRows/);
    assert.match(querySpecProblem({ ...spec, filters: {}, listRows: false, limit: 5 })!, /listRows/);
  });
});

describe("sortRows", () => {
  it("sorts by each option without changing the input", () => {
    const input = [...ALL];
    assert.deepEqual(ids(sortRows(input, "amount_desc")), [b.id, c.id, a.id, d.id]);
    assert.deepEqual(ids(sortRows(input, "close_date_asc")), [d.id, c.id, a.id, b.id]);
    assert.deepEqual(ids(sortRows(input, "created_date_desc")), [b.id, a.id, d.id, c.id]);
    assert.deepEqual(ids(input), ids(ALL));
  });

  it("uses the created date for deals with no activity when sorting by last activity", () => {
    // b has no activity and was created 2026-02-10, the same day as c's last activity; ids break the tie.
    assert.deepEqual(ids(sortRows(ALL, "last_activity_asc")), [d.id, b.id, c.id, a.id]);
  });
});

describe("clampLimit", () => {
  it("defaults, truncates and clamps", () => {
    assert.equal(clampLimit(undefined), ROW_LIMIT_DEFAULT);
    assert.equal(clampLimit(Number.NaN), ROW_LIMIT_DEFAULT);
    assert.equal(clampLimit(0), 1);
    assert.equal(clampLimit(3.9), 3);
    assert.equal(clampLimit(10_000), ROW_LIMIT_MAX);
  });
});

describe("runQuery", () => {
  it("returns one total group when not grouping", () => {
    const result = runQuery(ALL, { filters: { status: "open" }, groupBy: "none", aggregate: "sum_amount" });
    assert.deepEqual(result, { matched: 2, groups: [{ key: "all", count: 2, value: 400 }] });
  });

  it("still returns a total group when nothing matches", () => {
    const result = runQuery(ALL, { filters: { minAmount: 1_000_000 }, groupBy: "none", aggregate: "avg_amount" });
    assert.deepEqual(result, { matched: 0, groups: [{ key: "all", count: 0, value: null }] });
  });

  it("returns no groups when grouping and nothing matches", () => {
    const result = runQuery(ALL, { filters: { minAmount: 1_000_000 }, groupBy: "owner", aggregate: "count" });
    assert.deepEqual(result, { matched: 0, groups: [] });
  });

  it("sorts category groups by value, largest first", () => {
    const result = runQuery(ALL, { filters: {}, groupBy: "owner", aggregate: "sum_amount" });
    assert.deepEqual(result.groups, [
      { key: "Theo Lindqvist", count: 2, value: 500 },
      { key: "Dana Whitfield", count: 2, value: 100 },
    ]);
  });

  it("sorts time groups oldest first", () => {
    const result = runQuery(ALL, { filters: {}, groupBy: "close_quarter", aggregate: "count" });
    assert.deepEqual(result.groups.map((group) => group.key), ["2025-Q4", "2026-Q1", "2026-Q2"]);
    assert.deepEqual(result.groups.map((group) => group.count), [1, 2, 1]);
  });

  it("lists rows only when asked, sorted and cut at the limit", () => {
    const without = runQuery(ALL, { filters: {}, groupBy: "none", aggregate: "count" });
    assert.equal(without.rows, undefined);

    const withRows = runQuery(ALL, { filters: {}, groupBy: "none", aggregate: "count", listRows: true, limit: 2 });
    assert.deepEqual(ids(withRows.rows!), [b.id, c.id]);
    assert.equal(withRows.rowsTruncated, true);

    const all = runQuery(ALL, {
      filters: {},
      groupBy: "none",
      aggregate: "count",
      listRows: true,
      sortBy: "close_date_asc",
    });
    assert.deepEqual(ids(all.rows!), [d.id, c.id, a.id, b.id]);
    assert.equal(all.rowsTruncated, false);
  });
});

describe("scopeOpportunities", () => {
  it("keeps everything with no owner or segment", () => {
    const scope = scopeOpportunities(ALL, undefined, undefined);
    assert.ok(scope.ok);
    assert.equal(scope.owner, null);
    assert.equal(scope.opps.length, 4);
  });

  it("narrows to a resolved owner and a segment", () => {
    const scope = scopeOpportunities(ALL, "theo", "mid_market");
    assert.ok(scope.ok);
    assert.equal(scope.owner, "Theo Lindqvist");
    assert.deepEqual(ids(scope.opps), [b.id, c.id]);
  });

  it("refuses a blank owner instead of silently reporting the whole team", () => {
    for (const blank of ["", "  "]) {
      const scope = scopeOpportunities(ALL, blank, undefined);
      assert.ok(!scope.ok);
      assert.deepEqual(scope.allowedOwners, ["Dana Whitfield", "Theo Lindqvist"]);
    }
  });

  it("refuses an unknown owner and lists the allowed ones", () => {
    const scope = scopeOpportunities(ALL, "Priyanka", undefined);
    assert.ok(!scope.ok);
    assert.match(scope.problem, /Priyanka/);
    assert.deepEqual(scope.allowedOwners, ["Dana Whitfield", "Theo Lindqvist"]);
  });
});
