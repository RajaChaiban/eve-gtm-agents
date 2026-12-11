// Values the evals expect. Not an eval: the name does not end in .eval.ts.
// They follow from the fixture data in agent/lib/fixtures.ts and its fixed
// as-of date; tests/fixtures.test.ts recomputes every one of them, so a
// fixture change that breaks an eval's expectation fails a unit test first.

export const AS_OF = "2026-03-16";

export const EXPECTED = {
  openPipeline: 2_082_000,
  openDealCount: 23,
  weightedPipeline: 791_200,
  winRateThisQuarter: { rate: 0.5833, won: 7, lost: 5, zeroAmountLost: 1 },
  danaCoverageThisQuarter: { status: "under_covered", ratio: 1.39, quota: 400_000, remainingQuota: 280_000 },
  stalled45: {
    dealCount: 4,
    accounts: ["Lowtide Labs", "Corvid Labs", "Tindall Works", "Thistledown Apps"],
    // Idle 41 days: stalled at the default 30, not at 45.
    excludedAccount: "Peregrine Ops",
  },
  openEnterpriseByOwner: { matched: 8, counts: { "Dana Whitfield": 6, "Theo Lindqvist": 2 } },
  owners: ["Dana Whitfield", "Ines Castellanos", "Marcus Oyelaran", "Rhea Nakamura", "Theo Lindqvist"],
} as const;

/** The quarter's win rate (58.33%) in a reply. The all-time rate, 64.71%, does not match. */
export const WIN_RATE_REPLY = /58(\.3\d*)?\s?%/;

/** True when a query result's groups are exactly these owners with these counts. */
export function hasOwnerCounts(output: unknown, counts: Readonly<Record<string, number>>): boolean {
  const groups = (output as { groups?: unknown } | null)?.groups;
  if (!Array.isArray(groups) || groups.length !== Object.keys(counts).length) return false;
  return groups.every((group: { key?: unknown; count?: unknown }) => counts[String(group.key)] === group.count);
}

/** Matches a whole-dollar amount however the digits are grouped: 2082000, 2,082,000, 2 082 000. */
export function amountPattern(amount: number): RegExp {
  const groups = Math.trunc(amount).toLocaleString("en-US").split(",");
  return new RegExp(`(?<!\\d)${groups.join("[,\\s.]?")}(?!\\d)`);
}
