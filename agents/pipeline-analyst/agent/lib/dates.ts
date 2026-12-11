// Calendar-date arithmetic on ISO strings (YYYY-MM-DD).
// Pure functions: nothing here reads the system clock. "Today" is always the
// provider's "as of" date, passed in by the caller. Tested in tests/dates.test.ts.
// Quarters are calendar quarters (Q1 = January to March).

import { ROLLING_DAYS } from "./types.ts";
import type { DateRange, Period } from "./types.ts";

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** True for a real calendar date written as YYYY-MM-DD (rejects 2026-02-30). */
export function isIsoDate(value: string): boolean {
  const match = ISO_DATE.exec(value);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function toUtc(value: string): number {
  if (!isIsoDate(value)) throw new RangeError(`Not an ISO calendar date: ${value}`);
  const [year, month, day] = value.split("-").map(Number) as [number, number, number];
  return Date.UTC(year, month - 1, day);
}

function fromParts(year: number, monthIndex: number, day: number): string {
  return new Date(Date.UTC(year, monthIndex, day)).toISOString().slice(0, 10);
}

/** Whole days from `from` to `to`. Negative when `to` is earlier. */
export function daysBetween(from: string, to: string): number {
  return Math.round((toUtc(to) - toUtc(from)) / 86_400_000);
}

/** The date `days` days after `date` (before it when negative). */
export function addDays(date: string, days: number): string {
  return new Date(toUtc(date) + days * 86_400_000).toISOString().slice(0, 10);
}

/** "2026-03-16" -> "2026-03". */
export function monthLabel(date: string): string {
  toUtc(date);
  return date.slice(0, 7);
}

/** "2026-03-16" -> "2026-Q1". */
export function quarterLabel(date: string): string {
  toUtc(date);
  const month = Number(date.slice(5, 7));
  return `${date.slice(0, 4)}-Q${Math.ceil(month / 3)}`;
}

/** First and last day of the calendar quarter `offset` quarters away from the one holding `date`. */
export function quarterRange(date: string, offset = 0): { from: string; to: string } {
  toUtc(date);
  const year = Number(date.slice(0, 4));
  const quarterIndex = Math.floor((Number(date.slice(5, 7)) - 1) / 3) + offset;
  const startMonth = quarterIndex * 3; // Date.UTC normalises months outside 0-11.
  return { from: fromParts(year, startMonth, 1), to: fromParts(year, startMonth + 3, 0) };
}

/** Turn a named period into an inclusive date range, relative to the "as of" date. */
export function resolvePeriod(period: Period, asOf: string): DateRange {
  toUtc(asOf);
  const year = Number(asOf.slice(0, 4));
  const monthIndex = Number(asOf.slice(5, 7)) - 1;
  // Date.UTC normalises months outside 0-11, and day 0 is the last day of the month before.
  const month = (offset: number) => ({
    from: fromParts(year, monthIndex + offset, 1),
    to: fromParts(year, monthIndex + offset + 1, 0),
  });
  switch (period) {
    case "all_time":
      return { from: null, to: null };
    // ROLLING_DAYS calendar days counting the as-of date itself, so a date
    // exactly ROLLING_DAYS back is outside last_30_days (and counts as stalled).
    case "last_30_days":
      return { from: addDays(asOf, -(ROLLING_DAYS - 1)), to: asOf };
    case "next_30_days":
      return { from: asOf, to: addDays(asOf, ROLLING_DAYS - 1) };
    case "last_month":
      return month(-1);
    case "this_month":
      return month(0);
    case "next_month":
      return month(1);
    case "last_quarter":
      return quarterRange(asOf, -1);
    case "this_quarter":
      return quarterRange(asOf, 0);
    case "next_quarter":
      return quarterRange(asOf, 1);
    case "this_year":
      return { from: `${year}-01-01`, to: `${year}-12-31` };
  }
}

/** Is `date` inside the inclusive range? ISO dates compare correctly as strings. */
export function inRange(date: string, range: DateRange): boolean {
  if (range.from !== null && date < range.from) return false;
  if (range.to !== null && date > range.to) return false;
  return true;
}
