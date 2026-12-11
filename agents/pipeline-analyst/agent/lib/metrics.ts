// Harbor's pipeline metric definitions. Each metric is a pure function plus the
// sentence that defines it; tools return both, so the answer can quote the
// definition it used. No I/O, no clock, no eve imports. Tested in tests/metrics.test.ts.
// Change a definition here, never in the prompt.

import { daysBetween, inRange } from "./dates.ts";
import { OPEN_STAGES } from "./types.ts";
import type { DateRange, Opportunity, Quota, Stage } from "./types.ts";

/** Chance of winning by stage, used only for weighted pipeline. */
export const STAGE_PROBABILITY: Record<Stage, number> = {
  prospecting: 0.1,
  discovery: 0.25,
  proposal: 0.5,
  negotiation: 0.75,
  closed_won: 1,
  closed_lost: 0,
};

export const STALLED_DEFAULT_DAYS = 30;
export const STALLED_MIN_DAYS = 1;
export const STALLED_MAX_DAYS = 365;

/** Coverage at or above this multiple of remaining quota is treated as enough. */
export const COVERAGE_TARGET = 3;

export const METRIC_DEFINITIONS = {
  open_pipeline:
    "Open pipeline = the sum of amount over opportunities in an open stage " +
    "(prospecting, discovery, proposal, negotiation). Closed-won and closed-lost are excluded. " +
    "With a period, only opportunities whose expected close date falls in it are counted.",
  weighted_pipeline:
    "Weighted pipeline = the sum of amount x stage probability over open opportunities. " +
    "Probabilities: prospecting 10%, discovery 25%, proposal 50%, negotiation 75%. " +
    "With a period, only opportunities whose expected close date falls in it are counted.",
  win_rate:
    "Win rate = closed-won count / (closed-won count + closed-lost count), by number of " +
    "opportunities, not by amount. Open opportunities are excluded. Every closed-lost record " +
    "counts as a loss, including zero-amount ones such as a duplicate closed as lost; their " +
    "number is returned as zeroAmountLost. With a period, only opportunities whose close date " +
    "falls in it are counted.",
  quota_coverage:
    "Coverage = open pipeline with an expected close date in the quarter / remaining quota, " +
    "where remaining quota = quota - closed-won amount with a close date in the quarter. " +
    `Unweighted. The target is ${COVERAGE_TARGET}x, and the ratio is cut to two decimals, never ` +
    "rounded up. Open opportunities whose expected close date is already before the as-of date " +
    "still count; they are also reported separately as overdue. For the team, quota is the sum " +
    "of all rep quotas and pipeline includes reps without a quota.",
  stalled_deals:
    "Stalled deal = an open opportunity with no logged activity in the last N days, that is, " +
    "as-of date minus last activity date >= N. When no activity was ever logged, the created " +
    `date is used instead. N defaults to ${STALLED_DEFAULT_DAYS}.`,
} as const;

export function isOpen(opp: Opportunity): boolean {
  return (OPEN_STAGES as readonly string[]).includes(opp.stage);
}

/** Round to cents, so 0.1 x amount never shows binary noise. */
export function money(value: number): number {
  return Math.round(value * 100) / 100;
}

function sumAmount(opps: readonly Opportunity[]): number {
  return money(opps.reduce((sum, opp) => sum + opp.amount, 0));
}

export interface PipelineTotal {
  amount: number;
  dealCount: number;
}

/** Open opportunities only. `closeRange` narrows by expected close date. */
export function openPipeline(opps: readonly Opportunity[], closeRange?: DateRange): PipelineTotal {
  const open = opps.filter((opp) => isOpen(opp) && (!closeRange || inRange(opp.closeDate, closeRange)));
  return { amount: sumAmount(open), dealCount: open.length };
}

export interface WeightedStageRow {
  stage: Stage;
  probability: number;
  dealCount: number;
  amount: number;
  weightedAmount: number;
}

export interface WeightedPipeline extends PipelineTotal {
  weightedAmount: number;
  byStage: WeightedStageRow[];
}

export function weightedPipeline(opps: readonly Opportunity[], closeRange?: DateRange): WeightedPipeline {
  const open = opps.filter((opp) => isOpen(opp) && (!closeRange || inRange(opp.closeDate, closeRange)));
  const byStage = OPEN_STAGES.map((stage) => {
    const inStage = open.filter((opp) => opp.stage === stage);
    const amount = inStage.reduce((sum, opp) => sum + opp.amount, 0);
    return {
      stage,
      probability: STAGE_PROBABILITY[stage],
      dealCount: inStage.length,
      amount: money(amount),
      weightedAmount: money(amount * STAGE_PROBABILITY[stage]),
    };
  });
  return {
    amount: money(byStage.reduce((sum, row) => sum + row.amount, 0)),
    weightedAmount: money(byStage.reduce((sum, row) => sum + row.weightedAmount, 0)),
    dealCount: open.length,
    byStage,
  };
}

export interface WinRate {
  /** 0 to 1, four decimals. Null when nothing closed in scope. */
  rate: number | null;
  won: number;
  lost: number;
  /** Closed-lost records with amount 0. They are included in `lost`. */
  zeroAmountLost: number;
}

/** Closed opportunities only. `closeRange` narrows by actual close date. */
export function winRate(opps: readonly Opportunity[], closeRange?: DateRange): WinRate {
  const closed = opps.filter((opp) => !isOpen(opp) && (!closeRange || inRange(opp.closeDate, closeRange)));
  const won = closed.filter((opp) => opp.stage === "closed_won").length;
  return {
    rate: closed.length === 0 ? null : Math.round((won / closed.length) * 10_000) / 10_000,
    won,
    lost: closed.length - won,
    zeroAmountLost: closed.filter((opp) => opp.stage === "closed_lost" && opp.amount === 0).length,
  };
}

export type DaysCheck = { ok: true } | { ok: false; problem: string };

export function validateStalledDays(days: number): DaysCheck {
  if (!Number.isInteger(days) || days < STALLED_MIN_DAYS || days > STALLED_MAX_DAYS) {
    return { ok: false, problem: `days must be a whole number from ${STALLED_MIN_DAYS} to ${STALLED_MAX_DAYS}.` };
  }
  return { ok: true };
}

export interface StalledDeal {
  id: string;
  name: string;
  owner: string;
  stage: Stage;
  amount: number;
  closeDate: string;
  lastActivityDate: string | null;
  /** True when no activity was ever logged and the created date was used. */
  usedCreatedDate: boolean;
  daysSinceActivity: number;
  /** True when the expected close date is already before the as-of date. */
  closeDatePassed: boolean;
}

/** Open deals idle for at least `days`, longest idle first. */
export function stalledDeals(opps: readonly Opportunity[], asOf: string, days: number): StalledDeal[] {
  const check = validateStalledDays(days);
  if (!check.ok) throw new RangeError(check.problem);
  return opps
    .filter(isOpen)
    .map((opp) => ({
      id: opp.id,
      name: opp.name,
      owner: opp.owner,
      stage: opp.stage,
      amount: opp.amount,
      closeDate: opp.closeDate,
      lastActivityDate: opp.lastActivityDate,
      usedCreatedDate: opp.lastActivityDate === null,
      daysSinceActivity: daysBetween(opp.lastActivityDate ?? opp.createdDate, asOf),
      closeDatePassed: opp.closeDate < asOf,
    }))
    .filter((deal) => deal.daysSinceActivity >= days)
    .sort((a, b) => b.daysSinceActivity - a.daysSinceActivity || b.amount - a.amount || a.id.localeCompare(b.id));
}

export type CoverageStatus = "covered" | "under_covered" | "quota_attained" | "no_quota";

export interface Coverage {
  status: CoverageStatus;
  quota: number | null;
  closedWon: number;
  remainingQuota: number | null;
  openPipeline: number;
  openDealCount: number;
  /** The part of `openPipeline` whose expected close date is before the as-of date. */
  overdueAmount: number;
  overdueDealCount: number;
  /**
   * Open pipeline / remaining quota, cut (not rounded) to two decimals, so a
   * ratio just under the target never reads as the target. Null when there is
   * no quota or none remains.
   */
  ratio: number | null;
  target: number;
}

/**
 * Coverage for one scope (a rep or the team) in one quarter.
 * `opps` must already be limited to that scope; `quota` is its quota for the
 * quarter, or null when none is set.
 */
export function quotaCoverage(
  opps: readonly Opportunity[],
  quota: number | null,
  quarter: DateRange,
  asOf: string,
): Coverage {
  const inQuarter = opps.filter((opp) => inRange(opp.closeDate, quarter));
  const closedWon = sumAmount(inQuarter.filter((opp) => opp.stage === "closed_won"));
  const open = inQuarter.filter(isOpen);
  const overdue = open.filter((opp) => opp.closeDate < asOf);
  const openAmount = sumAmount(open);
  const base = {
    closedWon,
    openPipeline: openAmount,
    openDealCount: open.length,
    overdueAmount: sumAmount(overdue),
    overdueDealCount: overdue.length,
    target: COVERAGE_TARGET,
  };
  if (quota === null || quota <= 0) {
    return { ...base, status: "no_quota", quota: null, remainingQuota: null, ratio: null };
  }
  const remainingQuota = money(quota - closedWon);
  if (remainingQuota <= 0) {
    return { ...base, status: "quota_attained", quota, remainingQuota: 0, ratio: null };
  }
  // Compare and divide in whole cents, so the status never depends on rounding.
  const openCents = Math.round(openAmount * 100);
  const remainingCents = Math.round(remainingQuota * 100);
  return {
    ...base,
    status: openCents >= COVERAGE_TARGET * remainingCents ? "covered" : "under_covered",
    quota,
    remainingQuota,
    ratio: Math.floor((openCents * 100) / remainingCents) / 100,
  };
}

export type QuotaCheck = { ok: true; quota: number | null } | { ok: false; problem: string };

/**
 * Sum of quotas for a quarter label; one owner, or everyone when `owner` is
 * null. The quota is null when none is set. Two rows for the same owner and
 * quarter are refused: adding them up would double the quota without notice.
 */
export function quotaFor(quotas: readonly Quota[], quarter: string, owner: string | null): QuotaCheck {
  const rows = quotas.filter((quota) => quota.quarter === quarter && (owner === null || quota.owner === owner));
  const owners = rows.map((quota) => quota.owner);
  const repeated = [...new Set(owners.filter((name, index) => owners.indexOf(name) !== index))];
  if (repeated.length > 0) {
    return { ok: false, problem: `The quota data has more than one ${quarter} row for ${repeated.join(", ")}.` };
  }
  return { ok: true, quota: rows.length === 0 ? null : money(rows.reduce((sum, quota) => sum + quota.amount, 0)) };
}
