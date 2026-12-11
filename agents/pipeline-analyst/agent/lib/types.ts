// Shared types and the enums the tools expose to the model.
// The `as const` tuples are the single source for both the TypeScript types
// and the Zod enums in ./schemas.ts.

export const OPEN_STAGES = ["prospecting", "discovery", "proposal", "negotiation"] as const;
export const CLOSED_STAGES = ["closed_won", "closed_lost"] as const;
export const STAGES = [...OPEN_STAGES, ...CLOSED_STAGES] as const;
export type Stage = (typeof STAGES)[number];

export const SEGMENTS = ["smb", "mid_market", "enterprise"] as const;
export type Segment = (typeof SEGMENTS)[number];

/** A coarse stage filter. "closed" is won plus lost. */
export const STATUSES = ["open", "won", "lost", "closed", "any"] as const;
export type Status = (typeof STATUSES)[number];

/** Named periods, resolved against the "as of" date in code (see ./dates.ts). */
export const PERIODS = [
  "all_time",
  "last_30_days",
  "next_30_days",
  "last_month",
  "this_month",
  "next_month",
  "last_quarter",
  "this_quarter",
  "next_quarter",
  "this_year",
] as const;
export type Period = (typeof PERIODS)[number];

/**
 * Calendar days in the rolling periods, the as-of date included: last_30_days
 * ends on the as-of date, next_30_days starts on it.
 */
export const ROLLING_DAYS = 30;

/** Quarters that have quotas a coverage question can be asked about. */
export const COVERAGE_QUARTERS = ["this_quarter", "next_quarter"] as const;
export type CoverageQuarter = (typeof COVERAGE_QUARTERS)[number];

export const GROUP_BYS = ["none", "stage", "owner", "segment", "close_month", "close_quarter"] as const;
export type GroupBy = (typeof GROUP_BYS)[number];

export const AGGREGATES = ["count", "sum_amount", "avg_amount", "min_amount", "max_amount"] as const;
export type Aggregate = (typeof AGGREGATES)[number];

export const SORTS = ["amount_desc", "close_date_asc", "last_activity_asc", "created_date_desc"] as const;
export type Sort = (typeof SORTS)[number];

export const METRICS = ["open_pipeline", "weighted_pipeline", "win_rate"] as const;
export type Metric = (typeof METRICS)[number];

/** One opportunity. All dates are ISO calendar dates (YYYY-MM-DD), no time zone. */
export interface Opportunity {
  id: string;
  name: string;
  account: string;
  accountDomain: string;
  owner: string;
  stage: Stage;
  /** Whole US dollars. */
  amount: number;
  segment: Segment;
  createdDate: string;
  /** Expected close date while open; the actual close date once closed. */
  closeDate: string;
  /** Null when no activity has ever been logged. */
  lastActivityDate: string | null;
}

export interface Quota {
  owner: string;
  /** Calendar quarter label, for example "2026-Q1". */
  quarter: string;
  /** Whole US dollars of closed-won bookings. */
  amount: number;
}

/** An inclusive date range. A null bound is open-ended. */
export interface DateRange {
  from: string | null;
  to: string | null;
}

/** How a query names a date window: a named period, or explicit bounds. Never both. */
export interface DateFilter {
  period?: Period;
  from?: string;
  to?: string;
}
