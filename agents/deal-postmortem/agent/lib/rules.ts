// Postmortem rules that a spreadsheet formula could check.
// Pure functions only: no I/O, no model, no eve imports. Tested in tests/rules.test.ts.
// The model reads the sources and judges the reason; these functions check its work.

import type { CrmLossReason, Deal, EvidenceQuote, LossReason, Source } from "./types.ts";

/** Limits on evidence and the lesson. Change the numbers here, not in the prompt. */
export const LIMITS = {
  minQuotes: 2,
  maxQuotes: 6,
  minQuoteChars: 20,
  minQuoteWords: 4,
  maxQuoteChars: 400,
  maxLessonChars: 240,
} as const;

const OPPORTUNITY_ID = /^OPP-\d{4}$/;

/** "opp-1003 " -> "OPP-1003". Returns null when the text is not an opportunity id. */
export function normalizeOpportunityId(raw: string): string | null {
  const id = raw.trim().toUpperCase();
  return OPPORTUNITY_ID.test(id) ? id : null;
}

/**
 * Make two texts comparable without changing their words: typographic quotes
 * and dashes become plain ones, and any run of whitespace becomes one space.
 * Case, spelling and punctuation are kept, so a paraphrase still fails.
 */
export function normalizeText(text: string): string {
  return text
    .replace(/[\u2018\u2019\u201b]/g, "'")
    .replace(/[\u201c\u201d\u201f]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\s+/g, " ") // \s includes the non-breaking space
    .trim();
}

/** Strip one pair of quotation marks the model may have wrapped around a quote. */
export function unwrapQuote(quote: string): string {
  const text = normalizeText(quote);
  const wrapped = text.length >= 2 && /^["']/.test(text) && text.at(-1) === text[0];
  return wrapped ? text.slice(1, -1).trim() : text;
}

const WORD_CHAR = /[\p{L}\p{N}]/u;

function isWordChar(char: string | undefined): boolean {
  return char !== undefined && WORD_CHAR.test(char);
}

const DIGIT = /\p{N}/u;

function isDigit(char: string | undefined): boolean {
  return char !== undefined && DIGIT.test(char);
}

/**
 * Does the character at position j join the characters on either side into
 * one word? An apostrophe or hyphen between word characters ("can't",
 * "non-starter", "9,000-person") does, and so does a comma or full stop
 * between digits ("9,000", "2.5").
 */
function joins(text: string, j: number): boolean {
  const char = text[j];
  const left = text[j - 1];
  const right = text[j + 1];
  if (char === "'" || char === "-") return isWordChar(left) && isWordChar(right);
  if (char === "," || char === ".") return isDigit(left) && isDigit(right);
  return false;
}

/** Is position i inside a word? A joining character (see joins) is part of its word. */
function insideWord(text: string, i: number): boolean {
  const before = text[i - 1];
  const after = text[i];
  if (isWordChar(before) && isWordChar(after)) return true;
  return joins(text, i - 1) || joins(text, i);
}

/** A half-open range [start, end) in the normalised source text. */
export interface Span {
  start: number;
  end: number;
}

/**
 * Every place the quote appears in the normalised source as one continuous
 * span of whole words. A span that starts or ends in the middle of a word is
 * not a match.
 */
export function quoteSpans(quote: string, sourceText: string): Span[] {
  const haystack = normalizeText(sourceText);
  // Try the quote without its wrapping marks first, then with them, in case
  // the marks are part of the source.
  const needles = [...new Set([unwrapQuote(quote), normalizeText(quote)])].filter((needle) => needle !== "");
  const spans: Span[] = [];
  for (const needle of needles) {
    for (let start = haystack.indexOf(needle); start !== -1; start = haystack.indexOf(needle, start + 1)) {
      const end = start + needle.length;
      if (!insideWord(haystack, start) && !insideWord(haystack, end)) spans.push({ start, end });
    }
  }
  return spans;
}

/** Is the quote one continuous span of whole words of the source text? */
export function quoteAppearsIn(quote: string, sourceText: string): boolean {
  return quoteSpans(quote, sourceText).length > 0;
}

const NEGATION_BEFORE = /(?:^|[^\p{L}\p{N}'])(no|not|never|cannot|without|nor|neither|hardly|barely|\p{L}+n't) $/iu;

/**
 * The negation word the source has directly before the quote ("No" before
 * "competitor mentioned"), or null. Cutting that word off reverses the meaning.
 * Null as well when the quote is not in the source.
 */
export function negationBefore(quote: string, sourceText: string): string | null {
  const haystack = normalizeText(sourceText);
  for (const span of quoteSpans(quote, sourceText)) {
    const match = NEGATION_BEFORE.exec(haystack.slice(0, span.start));
    if (match) return match[1]!;
  }
  return null;
}

export function wordCount(text: string): number {
  const trimmed = normalizeText(text);
  return trimmed === "" ? 0 : trimmed.split(" ").length;
}

/** Is the quote long enough to mean something and short enough to be a quote? */
export function quoteLengthProblem(quote: string): string | null {
  const text = unwrapQuote(quote);
  if (text.length < LIMITS.minQuoteChars || wordCount(text) < LIMITS.minQuoteWords) {
    return `is too short (need at least ${LIMITS.minQuoteWords} words and ${LIMITS.minQuoteChars} characters)`;
  }
  if (text.length > LIMITS.maxQuoteChars) {
    return `is too long (at most ${LIMITS.maxQuoteChars} characters)`;
  }
  return null;
}

export function findSource(deal: Deal, sourceId: string): Source | null {
  const wanted = sourceId.trim().toUpperCase();
  return deal.sources.find((source) => source.id.toUpperCase() === wanted) ?? null;
}

export interface Eligibility {
  eligible: boolean;
  /** Why no finding can be recorded. Empty means one can. */
  blockers: string[];
}

/** A postmortem needs a closed-lost deal, a CRM reason to compare with, and something to read. */
export function dealEligibility(deal: Deal): Eligibility {
  const blockers: string[] = [];
  if (deal.stage !== "closed_lost") {
    blockers.push(`The deal is ${deal.stage.replace("_", " ")}, not closed lost.`);
  } else if (deal.crmLossReason === null) {
    blockers.push("The CRM has no loss reason for this deal.");
  }
  // A source too short to hold one quote gives nothing to quote from.
  if (!deal.sources.some((source) => normalizeText(source.text).length >= LIMITS.minQuoteChars)) {
    blockers.push("The deal has no notes, emails or call snippets to quote from.");
  }
  return { eligible: blockers.length === 0, blockers };
}

export interface EvidenceCheck {
  ok: boolean;
  problems: string[];
  /** Ids of the sources that carried at least one verified quote. */
  verifiedSourceIds: string[];
}

/** Check every quote against the source it cites. One bad quote fails the whole set. */
export function verifyEvidence(evidence: readonly EvidenceQuote[], deal: Deal): EvidenceCheck {
  const problems: string[] = [];
  const verified = new Set<string>();
  /** Spans already taken by accepted quotes, per source id. */
  const taken = new Map<string, Span[]>();
  /** "source id|quote text" of every accepted quote. */
  const seen = new Set<string>();

  if (evidence.length < LIMITS.minQuotes) {
    problems.push(`Give at least ${LIMITS.minQuotes} evidence quotes (got ${evidence.length}).`);
  }
  if (evidence.length > LIMITS.maxQuotes) {
    problems.push(`Give at most ${LIMITS.maxQuotes} evidence quotes (got ${evidence.length}).`);
  }

  evidence.forEach((item, index) => {
    const label = `Quote ${index + 1}`;
    const source = findSource(deal, item.sourceId);
    if (source === null) {
      problems.push(`${label} cites source "${item.sourceId}", which is not a source of ${deal.id}.`);
      return;
    }
    const lengthProblem = quoteLengthProblem(item.quote);
    if (lengthProblem !== null) {
      problems.push(`${label} ${lengthProblem}.`);
      return;
    }
    const spans = quoteSpans(item.quote, source.text);
    if (spans.length === 0) {
      problems.push(
        `${label} does not appear word for word in ${source.id}. Copy one continuous span of whole ` +
          "words: no paraphrase, no ellipsis, no joined sentences from different places.",
      );
      return;
    }
    const negation = negationBefore(item.quote, source.text);
    if (negation !== null) {
      problems.push(
        `${label} starts right after "${negation}" in ${source.id}, which can reverse its meaning. ` +
          "Start the quote at that word or earlier.",
      );
      return;
    }
    // Compare positions, not only strings: a quote inside or across an earlier one is the
    // same passage. The same words twice from one source count once, even when the
    // source says them twice.
    const text = `${source.id}|${unwrapQuote(item.quote)}`;
    const used = taken.get(source.id) ?? [];
    const free = spans.find((span) => used.every((other) => span.end <= other.start || span.start >= other.end));
    if (free === undefined || seen.has(text)) {
      problems.push(`${label} repeats or overlaps an earlier quote from ${source.id}. Choose a separate passage.`);
      return;
    }
    seen.add(text);
    taken.set(source.id, [...used, free]);
    verified.add(source.id);
  });

  return { ok: problems.length === 0, problems, verifiedSourceIds: [...verified] };
}

/** The finding agrees with the CRM only when both name the same reason. "other" never agrees. */
export function agreesWithCrm(primaryReason: LossReason, crmLossReason: CrmLossReason | null): boolean {
  return crmLossReason !== null && primaryReason === crmLossReason;
}

/** The lesson is not blank and not an essay. Code does not count sentences. */
export function lessonProblem(lesson: string): string | null {
  const text = normalizeText(lesson);
  if (text === "") return "The lesson is empty.";
  if (text.length > LIMITS.maxLessonChars) {
    return `The lesson is ${text.length} characters; the limit is ${LIMITS.maxLessonChars}.`;
  }
  return null;
}

export interface Finding {
  evidence: readonly EvidenceQuote[];
  primaryReason: LossReason;
  agreesWithCrm: boolean;
  lesson: string;
}

export type FindingCheck =
  | { ok: true; agreesWithCrm: boolean; writeBackNeeded: boolean }
  | { ok: false; problems: string[] };

/** Does the model's finding survive every hard rule? */
export function validateFinding(finding: Finding, deal: Deal): FindingCheck {
  const eligibility = dealEligibility(deal);
  if (!eligibility.eligible) return { ok: false, problems: eligibility.blockers };

  const problems = [...verifyEvidence(finding.evidence, deal).problems];
  const expected = agreesWithCrm(finding.primaryReason, deal.crmLossReason);
  if (finding.agreesWithCrm !== expected) {
    problems.push(
      `agreesWithCrm must be ${expected}: the CRM says "${deal.crmLossReason}" and the finding says ` +
        `"${finding.primaryReason}".`,
    );
  }
  const lesson = lessonProblem(finding.lesson);
  if (lesson !== null) problems.push(lesson);

  if (problems.length > 0) return { ok: false, problems };
  return { ok: true, agreesWithCrm: expected, writeBackNeeded: !expected };
}

export type CrmUpdateCheck =
  | { ok: true; previousReason: CrmLossReason }
  | { ok: false; problems: string[] };

/** May the CRM loss reason of this deal be changed to newReason on this evidence? */
export function validateCrmUpdate(
  deal: Deal,
  evidence: readonly EvidenceQuote[],
  newReason: LossReason,
): CrmUpdateCheck {
  const eligibility = dealEligibility(deal);
  if (!eligibility.eligible || deal.crmLossReason === null) {
    return { ok: false, problems: eligibility.blockers };
  }
  const problems = [...verifyEvidence(evidence, deal).problems];
  if (deal.crmLossReason === newReason) {
    problems.push(`The CRM already says "${newReason}". There is nothing to correct.`);
  }
  if (problems.length > 0) return { ok: false, problems };
  return { ok: true, previousReason: deal.crmLossReason };
}

/** What the approver reads before a CRM write: the change, the note and every quote with its source. */
export function approvalPrompt(input: {
  opportunityId: string;
  evidence: readonly EvidenceQuote[];
  newReason: LossReason;
  note: string;
}): string {
  const id = normalizeOpportunityId(input.opportunityId) ?? normalizeText(input.opportunityId);
  return [
    `Change the CRM loss reason of ${id} to "${input.newReason}"?`,
    `Note: ${normalizeText(input.note)}`,
    "Evidence:",
    // Every model-supplied field is collapsed to one line, so none can add a line of its own.
    ...input.evidence.map((item) => `[${normalizeText(item.sourceId).toUpperCase()}] "${unwrapQuote(item.quote)}"`),
  ].join("\n");
}

/** What happens after an accepted finding. */
export const NEXT_STEP = {
  agrees: "The CRM reason is right. Do not call update_crm_loss_reason. Report the finding.",
  disagrees:
    "The CRM reason is wrong. Call update_crm_loss_reason once with the same evidence and the " +
    "primary reason. Code checks it again, then a person approves it before anything is written.",
} as const;
