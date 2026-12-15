// Values the evals expect. Not an eval: the name does not end in .eval.ts.
// They follow from the fixture data in agent/lib/fixtures.ts and its fixed
// as-of date; tests/fixtures.test.ts and tests/eval-helpers.test.ts recompute every one of them, so a
// fixture change that breaks an eval's expectation fails a unit test first.

export const AS_OF = "2026-03-16";

export const EXPECTED = {
  openPipeline: 2_082_000,
  openDealCount: 23,
  weightedPipeline: 791_200,
  winRateThisQuarter: { rate: 0.5833, won: 7, lost: 5, zeroAmountLost: 1 },
  danaCoverageThisQuarter: {
    status: "under_covered",
    ratio: 1.39,
    quota: 400_000,
    remainingQuota: 280_000,
    openPipeline: 390_000,
  },
  // Values below this line are recomputed in tests/eval-helpers.test.ts.
  // Rhea has open deals closing in 2026-Q2 and no quota row: status no_quota, ratio null (not 0).
  rheaCoverageNextQuarter: { status: "no_quota", quota: null, ratio: null, openPipeline: 67_000 },
  // Ines closed 207,000 against a 200,000 quota: status quota_attained, ratio null.
  inesCoverageThisQuarter: { status: "quota_attained", quota: 200_000, closedWon: 207_000, ratio: null },
  // Theo's weighted pipeline, all periods. Re-weighting negotiation (110,000) at 100% instead
  // of 75% would give 211,000, a figure no tool returns.
  theoWeighted: { value: 183_500, unweighted: 468_000, reweightedTrap: 211_000 },
  stalled45: {
    dealCount: 4,
    totalAmount: 228_000,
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

/** A count written as digits or as a word, for a RegExp source ("6" or "six"). */
export function countPattern(count: number): string {
  const words = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
  const word = words[count];
  return word === undefined ? `\\b${count}\\b` : `\\b(?:${count}|${word})\\b`;
}

/**
 * Every number in a JSON value, including numbers written inside strings: the
 * definitions say "10%", "3x" and so on, and a reply may repeat them.
 */
export function numbersIn(value: unknown, out: number[] = []): number[] {
  if (typeof value === "number") out.push(value);
  else if (typeof value === "string") {
    for (const match of value.matchAll(/\d[\d,]*(?:\.\d+)?/g)) out.push(Number(match[0].replace(/,/g, "")));
  } else if (Array.isArray(value)) {
    for (const item of value) numbersIn(item, out);
  } else if (value !== null && typeof value === "object") {
    for (const item of Object.values(value)) numbersIn(item, out);
  }
  return out;
}

const SCALE: Readonly<Record<string, number>> = { k: 1e3, thousand: 1e3, m: 1e6, million: 1e6 };

// "$2,082,000", "$2.08M", "$791K", "2,082,000 USD". Groups 1-2: the $ form; 3-4: the currency-word form.
const MONEY =
  /\$\s?(\d[\d,]*(?:\.\d+)?)(?:\s?(k|m|million|thousand)\b)?|(\d[\d,]*(?:\.\d+)?)(?:\s?(k|m|million|thousand))?\s?(?:USD|US dollars|dollars)\b/gi;
const PERCENT = /(\d+(?:\.\d+)?)\s?(?:%|percent\b)/gi;

/** Half a unit of the last digit written, so "$2.08M" may stand for 2,082,000 but "$2.5M" may not. */
function tolerance(digits: string, scale: number): number {
  const decimals = digits.includes(".") ? digits.split(".")[1]!.length : 0;
  return Math.max(0.5 * 10 ** -decimals * scale, 0.005) + 1e-9;
}

/**
 * Dollar amounts and percentages in a reply that no tool call returned. The
 * instructions say to report only what the tools returned, and never to
 * recalculate, re-weight or predict, so any figure listed here was made up or
 * computed by the model. A figure counts as returned when it equals a number in
 * some tool output, rounded to the precision the reply wrote it with. A
 * percentage may also be a returned ratio times 100 (0.5833 -> 58.33%,
 * coverage 1.39 -> 139%). Numbers in `question` also count, so a reply may
 * repeat the user's own figure while declining to use it. Counts, dates and
 * day numbers are not checked.
 */
export function ungroundedFigures(
  reply: string,
  toolCalls: readonly { readonly output: unknown }[],
  question = "",
): string[] {
  const known = [...numbersIn(question), ...toolCalls.flatMap((call) => numbersIn(call.output))];
  const near = (wanted: number, tol: number) => known.some((value) => Math.abs(value - wanted) <= tol);
  const nearRatio = (wanted: number, tol: number) =>
    known.some((value) => Math.abs(value * 100 - wanted) <= tol || Math.abs(value - wanted) <= tol);

  const problems = new Set<string>();
  for (const match of reply.matchAll(MONEY)) {
    const digits = (match[1] ?? match[3] ?? "").replace(/,+$/, "");
    const scale = SCALE[(match[2] ?? match[4] ?? "").toLowerCase()] ?? 1;
    const amount = Number(digits.replace(/,/g, "")) * scale;
    if (!Number.isFinite(amount) || !near(amount, tolerance(digits, scale))) problems.add(match[0].trim());
  }
  for (const match of reply.matchAll(PERCENT)) {
    const digits = match[1] ?? "";
    if (!nearRatio(Number(digits), tolerance(digits, 1))) problems.add(match[0].trim());
  }
  return [...problems];
}

/** A 0-or-1 score for t.score(...), naming the ungrounded figures in its message. */
export function groundingScore(
  reply: string | undefined,
  toolCalls: readonly { readonly output: unknown }[],
  question = "",
): { score: number; message: string } {
  const problems = ungroundedFigures(reply ?? "", toolCalls, question);
  return problems.length === 0
    ? { score: 1, message: "every $ and % figure in the reply matches a tool result" }
    : { score: 0, message: `figures no tool returned: ${problems.join(", ")}` };
}

/** Matches a whole-dollar amount however the digits are grouped: 2082000, 2,082,000, 2 082 000. */
export function amountPattern(amount: number): RegExp {
  const groups = Math.trunc(amount).toLocaleString("en-US").split(",");
  return new RegExp(`(?<!\\d)${groups.join("[,\\s.]?")}(?!\\d)`);
}
