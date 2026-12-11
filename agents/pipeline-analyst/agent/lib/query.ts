// The typed query engine behind query_opportunities. The model picks filters,
// a group-by and an aggregate from enums; this file does the rest. There is no
// SQL and no expression language. Pure functions, tested in tests/query.test.ts.

import { inRange, isIsoDate, monthLabel, quarterLabel, resolvePeriod } from "./dates.ts";
import { money } from "./metrics.ts";
import { OPEN_STAGES, STAGES } from "./types.ts";
import type {
  Aggregate,
  DateFilter,
  DateRange,
  GroupBy,
  Opportunity,
  Segment,
  Sort,
  Stage,
  Status,
} from "./types.ts";

export const ROW_LIMIT_DEFAULT = 10;
export const ROW_LIMIT_MAX = 40;

export interface QueryFilters {
  status?: Status;
  stages?: readonly Stage[];
  /** Canonical owner names (see resolveOwner). */
  owners?: readonly string[];
  segments?: readonly Segment[];
  closeDate?: DateRange;
  createdDate?: DateRange;
  /** Opportunities with no logged activity never match this filter, even an open-ended (all_time) one. */
  lastActivityDate?: DateRange;
  minAmount?: number;
  maxAmount?: number;
}

export interface QuerySpec {
  filters: QueryFilters;
  groupBy: GroupBy;
  aggregate: Aggregate;
  listRows?: boolean;
  sortBy?: Sort;
  limit?: number;
}

export interface QueryGroup {
  key: string;
  count: number;
  /** The chosen aggregate. Null for avg/min/max over no rows. */
  value: number | null;
}

export interface QueryResult {
  matched: number;
  groups: QueryGroup[];
  rows?: Opportunity[];
  /** True when `rows` was cut off at the limit. */
  rowsTruncated?: boolean;
}

/**
 * Match a name the model typed to a known owner: the full name ignoring case,
 * or a first or last name when exactly one owner has it. Initials and other
 * abbreviations do not match. Null means unknown or ambiguous.
 */
export function resolveOwner(input: string, knownOwners: readonly string[]): string | null {
  const wanted = input.trim().toLowerCase().replace(/\s+/g, " ");
  if (wanted === "") return null;
  const exact = knownOwners.find((owner) => owner.toLowerCase() === wanted);
  if (exact) return exact;
  const byOneName = knownOwners.filter((owner) => {
    const parts = owner.toLowerCase().split(" ");
    return parts[0] === wanted || parts[parts.length - 1] === wanted;
  });
  return byOneName.length === 1 ? byOneName[0]! : null;
}

export type OwnersCheck = { ok: true; owners: string[] } | { ok: false; unknown: string[] };

/** Resolve every name, or report the ones that match no owner. Duplicates collapse. */
export function resolveOwners(inputs: readonly string[], knownOwners: readonly string[]): OwnersCheck {
  const owners: string[] = [];
  const unknown: string[] = [];
  for (const input of inputs) {
    const owner = resolveOwner(input, knownOwners);
    if (owner === null) unknown.push(input);
    else if (!owners.includes(owner)) owners.push(owner);
  }
  return unknown.length > 0 ? { ok: false, unknown } : { ok: true, owners };
}

/** Distinct owner names, sorted. */
export function ownersOf(opps: readonly Opportunity[]): string[] {
  return [...new Set(opps.map((opp) => opp.owner))].sort();
}

export type RangeCheck = { ok: true; range: DateRange | undefined } | { ok: false; problem: string };

/** Build a date range from optional explicit bounds, rejecting bad or reversed dates. */
export function explicitRange(label: string, from?: string, to?: string): RangeCheck {
  if (from === undefined && to === undefined) return { ok: true, range: undefined };
  for (const value of [from, to]) {
    if (value !== undefined && !isIsoDate(value)) {
      return { ok: false, problem: `${label}: "${value}" is not a real date in YYYY-MM-DD form.` };
    }
  }
  if (from !== undefined && to !== undefined && from > to) {
    return { ok: false, problem: `${label}: the from date ${from} is after the to date ${to}.` };
  }
  return { ok: true, range: { from: from ?? null, to: to ?? null } };
}

/**
 * Resolve one date filter of a query: a named period (against the as-of date)
 * or explicit bounds, never both. `all_time` is an open-ended range: it keeps
 * every close or created date, but a last-activity filter still drops
 * opportunities with no activity ever.
 */
export function resolveDateFilter(label: string, filter: DateFilter | undefined, asOf: string): RangeCheck {
  if (filter === undefined) return { ok: true, range: undefined };
  const hasBounds = filter.from !== undefined || filter.to !== undefined;
  if (filter.period !== undefined) {
    if (hasBounds) return { ok: false, problem: `${label}: give a period, or from/to, not both.` };
    return { ok: true, range: resolvePeriod(filter.period, asOf) };
  }
  if (!hasBounds) return { ok: false, problem: `${label}: give a period, or a from and/or to date.` };
  return explicitRange(label, filter.from, filter.to);
}

function stageMatchesStatus(stage: Stage, status: Status): boolean {
  switch (status) {
    case "any":
      return true;
    case "open":
      return (OPEN_STAGES as readonly Stage[]).includes(stage);
    case "closed":
      return !(OPEN_STAGES as readonly Stage[]).includes(stage);
    case "won":
      return stage === "closed_won";
    case "lost":
      return stage === "closed_lost";
  }
}

/** Every filter that is set must match (AND). Values inside one list filter are alternatives (OR). */
export function applyFilters(opps: readonly Opportunity[], filters: QueryFilters): Opportunity[] {
  return opps.filter((opp) => {
    if (filters.status !== undefined && !stageMatchesStatus(opp.stage, filters.status)) return false;
    if (filters.stages && filters.stages.length > 0 && !filters.stages.includes(opp.stage)) return false;
    if (filters.owners && filters.owners.length > 0 && !filters.owners.includes(opp.owner)) return false;
    if (filters.segments && filters.segments.length > 0 && !filters.segments.includes(opp.segment)) return false;
    if (filters.closeDate && !inRange(opp.closeDate, filters.closeDate)) return false;
    if (filters.createdDate && !inRange(opp.createdDate, filters.createdDate)) return false;
    if (
      filters.lastActivityDate &&
      (opp.lastActivityDate === null || !inRange(opp.lastActivityDate, filters.lastActivityDate))
    ) {
      return false;
    }
    if (filters.minAmount !== undefined && opp.amount < filters.minAmount) return false;
    if (filters.maxAmount !== undefined && opp.amount > filters.maxAmount) return false;
    return true;
  });
}

export function groupKey(opp: Opportunity, groupBy: GroupBy): string {
  switch (groupBy) {
    case "none":
      return "all";
    case "stage":
      return opp.stage;
    case "owner":
      return opp.owner;
    case "segment":
      return opp.segment;
    case "close_month":
      return monthLabel(opp.closeDate);
    case "close_quarter":
      return quarterLabel(opp.closeDate);
  }
}

/** Amounts are rounded to cents with the same helper the metric functions use. */
export function aggregate(opps: readonly Opportunity[], kind: Aggregate): number | null {
  const amounts = opps.map((opp) => opp.amount);
  const sum = amounts.reduce((total, amount) => total + amount, 0);
  switch (kind) {
    case "count":
      return opps.length;
    case "sum_amount":
      return money(sum);
    case "avg_amount":
      return amounts.length === 0 ? null : money(sum / amounts.length);
    case "min_amount":
      return amounts.length === 0 ? null : money(Math.min(...amounts));
    case "max_amount":
      return amounts.length === 0 ? null : money(Math.max(...amounts));
  }
}

export function sortRows(opps: readonly Opportunity[], sortBy: Sort): Opportunity[] {
  const byId = (a: Opportunity, b: Opportunity) => a.id.localeCompare(b.id);
  const rows = [...opps];
  switch (sortBy) {
    case "amount_desc":
      return rows.sort((a, b) => b.amount - a.amount || byId(a, b));
    case "close_date_asc":
      return rows.sort((a, b) => a.closeDate.localeCompare(b.closeDate) || byId(a, b));
    case "created_date_desc":
      return rows.sort((a, b) => b.createdDate.localeCompare(a.createdDate) || byId(a, b));
    case "last_activity_asc":
      // Oldest activity first; "never" sorts before any date, using the created date.
      return rows.sort(
        (a, b) =>
          (a.lastActivityDate ?? a.createdDate).localeCompare(b.lastActivityDate ?? b.createdDate) || byId(a, b),
      );
  }
}

export function clampLimit(limit: number | undefined): number {
  if (limit === undefined || !Number.isFinite(limit)) return ROW_LIMIT_DEFAULT;
  return Math.min(ROW_LIMIT_MAX, Math.max(1, Math.trunc(limit)));
}

/**
 * Why a query cannot be run as asked, or null when it can. These inputs would
 * otherwise give a result that looks real: a zero from filters that exclude
 * each other, or a sort and limit that were silently ignored.
 */
export function querySpecProblem(spec: QuerySpec): string | null {
  const { status, stages, minAmount, maxAmount } = spec.filters;
  if (status !== undefined && stages && stages.length > 0) {
    if (!stages.some((stage) => stageMatchesStatus(stage, status))) {
      const allowed = STAGES.filter((stage) => stageMatchesStatus(stage, status));
      return (
        `status "${status}" and stages [${stages.join(", ")}] exclude each other, so nothing can match. ` +
        `Stages with status "${status}": ${allowed.join(", ")}. Drop status or change stages.`
      );
    }
  }
  if (minAmount !== undefined && maxAmount !== undefined && minAmount > maxAmount) {
    return `minAmount ${minAmount} is greater than maxAmount ${maxAmount}.`;
  }
  if (!spec.listRows && (spec.sortBy !== undefined || spec.limit !== undefined)) {
    return "sortBy and limit only apply to listed rows. Set listRows: true, or drop them.";
  }
  return null;
}

/**
 * Filter, group and aggregate. Time groups sort oldest first; other groups
 * sort by value, largest first, then by key. With no matches and no grouping
 * there is still one "all" group, so a total is always present.
 */
export function runQuery(opps: readonly Opportunity[], spec: QuerySpec): QueryResult {
  const matched = applyFilters(opps, spec.filters);

  const buckets = new Map<string, Opportunity[]>();
  if (spec.groupBy === "none") buckets.set("all", []);
  for (const opp of matched) {
    const key = groupKey(opp, spec.groupBy);
    const bucket = buckets.get(key);
    if (bucket) bucket.push(opp);
    else buckets.set(key, [opp]);
  }

  const groups: QueryGroup[] = [...buckets].map(([key, bucket]) => ({
    key,
    count: bucket.length,
    value: aggregate(bucket, spec.aggregate),
  }));
  const timeGrouped = spec.groupBy === "close_month" || spec.groupBy === "close_quarter";
  groups.sort((a, b) =>
    timeGrouped ? a.key.localeCompare(b.key) : (b.value ?? 0) - (a.value ?? 0) || a.key.localeCompare(b.key),
  );

  const result: QueryResult = { matched: matched.length, groups };
  if (spec.listRows) {
    const limit = clampLimit(spec.limit);
    const sorted = sortRows(matched, spec.sortBy ?? "amount_desc");
    result.rows = sorted.slice(0, limit);
    result.rowsTruncated = sorted.length > limit;
  }
  return result;
}

export type ScopeCheck =
  | { ok: true; owner: string | null; opps: Opportunity[] }
  | { ok: false; problem: string; allowedOwners: string[] };

/**
 * Narrow to one owner and/or one segment for a metric. `undefined` means the
 * whole team. A name that is blank or matches nobody is refused with the list
 * of names that would work, so a malformed owner never returns a team figure.
 */
export function scopeOpportunities(
  opps: readonly Opportunity[],
  ownerInput: string | undefined,
  segment: Segment | undefined,
): ScopeCheck {
  const allowedOwners = ownersOf(opps);
  let owner: string | null = null;
  if (ownerInput !== undefined) {
    owner = resolveOwner(ownerInput, allowedOwners);
    if (owner === null) {
      return { ok: false, problem: `"${ownerInput}" does not match exactly one opportunity owner.`, allowedOwners };
    }
  }
  return {
    ok: true,
    owner,
    opps: opps.filter((opp) => (owner === null || opp.owner === owner) && (!segment || opp.segment === segment)),
  };
}
