// Everything about a call that a spreadsheet formula could work out.
// Pure functions only: no I/O, no model, no eve imports. Tested in tests/.
// The model never re-derives these; tools compute them and hand over the result.

import { ADVICE, BANDS, COMPETITORS, CUSTOMER_STORIES, GRADABLE, QUOTE, RUBRIC, TARGETS } from "./talk-track.ts";
import { MEASURE_IDS } from "./types.ts";
import type {
  Band,
  CoachingPoint,
  Competitor,
  CompetitorMention,
  Criterion,
  Judgment,
  MeasureFlag,
  Measures,
  Score,
  Scorecard,
  ScoredCriterion,
  Speaker,
  Transcript,
} from "./types.ts";

// ---------------------------------------------------------------------------
// Measures
// ---------------------------------------------------------------------------

/** Words are runs of non-space text that contain a letter or a digit. A lone dash is not a word. */
export function wordCount(text: string): number {
  return text.split(/\s+/).filter((token) => /[\p{L}\p{N}]/u.test(token)).length;
}

export function wordsBySpeaker(transcript: Transcript): Record<Speaker, number> {
  const totals: Record<Speaker, number> = { rep: 0, prospect: 0 };
  for (const turn of transcript.turns) totals[turn.speaker] += wordCount(turn.text);
  return totals;
}

/** Rep words over all words, rounded to two decimals. 0 when nobody spoke. */
export function repTalkShare(transcript: Transcript): number {
  const { rep, prospect } = wordsBySpeaker(transcript);
  const total = rep + prospect;
  return total === 0 ? 0 : Math.round((rep / total) * 100) / 100;
}

/** Question marks in rep turns. "Really??" counts once. */
export function countRepQuestions(transcript: Transcript): number {
  let count = 0;
  for (const turn of transcript.turns) {
    if (turn.speaker === "rep") count += (turn.text.match(/\?+/g) ?? []).length;
  }
  return count;
}

/**
 * The longest stretch of rep talk with no prospect turn in between, in words.
 * Back-to-back turns by two reps count as one stretch. Ties keep the earlier one.
 */
export function longestRepMonologue(transcript: Transcript): { words: number; startTurn: number | null } {
  let best = { words: 0, startTurn: null as number | null };
  let runWords = 0;
  let runStart: number | null = null;
  transcript.turns.forEach((turn, index) => {
    if (turn.speaker !== "rep") {
      runWords = 0;
      runStart = null;
      return;
    }
    if (runStart === null) runStart = index + 1;
    runWords += wordCount(turn.text);
    if (runWords > best.words) best = { words: runWords, startTurn: runStart };
  });
  return best;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Whole-word, case-insensitive mentions of each competitor. Competitors nobody named are left out. */
export function competitorMentions(
  transcript: Transcript,
  competitors: readonly Competitor[] = COMPETITORS,
): CompetitorMention[] {
  const mentions: CompetitorMention[] = [];
  for (const competitor of competitors) {
    // Longest alias first, so "Portico Cloud" is one mention and not also a "Portico".
    // A space in an alias also matches a hyphen or dash: "Drift Line" counts "Drift-Line".
    const aliases = [...competitor.aliases]
      .sort((a, b) => b.length - a.length)
      .map((alias) => escapeRegExp(alias).replace(/\s+/g, "[\\s\\-\\u2010-\\u2015]+"));
    if (aliases.length === 0) continue;
    const pattern = new RegExp(`(?<![\\p{L}\\p{N}])(?:${aliases.join("|")})(?![\\p{L}\\p{N}])`, "giu");
    const counts: Record<Speaker, number> = { rep: 0, prospect: 0 };
    for (const turn of transcript.turns) counts[turn.speaker] += (turn.text.match(pattern) ?? []).length;
    const total = counts.rep + counts.prospect;
    if (total > 0) mentions.push({ name: competitor.name, total, byRep: counts.rep, byProspect: counts.prospect });
  }
  return mentions;
}

/** A share from 0 to 1 as a percent with at most one decimal: 0.604 -> 60.4. */
function percentText(share: number): number {
  return Math.round(share * 1000) / 10;
}

export function measureFlags(measures: Omit<Measures, "flags">): MeasureFlag[] {
  const flags: MeasureFlag[] = [];
  // Compare the exact share, not the rounded repTalkShare: 60.4% is over a 60% target.
  const words = measures.repWords + measures.prospectWords;
  const share = words === 0 ? 0 : measures.repWords / words;
  if (share > TARGETS.maxRepTalkShare) {
    flags.push({
      measure: "talk_share",
      message:
        `The rep spoke ${percentText(share)}% of the words ` +
        `(target: ${percentText(TARGETS.maxRepTalkShare)}% or less).`,
    });
  }
  if (measures.repQuestions < TARGETS.minRepQuestions) {
    flags.push({
      measure: "questions",
      message: `The rep asked ${measures.repQuestions} questions (target: ${TARGETS.minRepQuestions} or more).`,
    });
  }
  if (measures.longestRepMonologueWords > TARGETS.maxMonologueWords) {
    flags.push({
      measure: "monologue",
      message:
        `The longest rep monologue ran ${measures.longestRepMonologueWords} words from turn ` +
        `${measures.longestRepMonologueTurn} (target: ${TARGETS.maxMonologueWords} or fewer).`,
    });
  }
  return flags;
}

export function computeMeasures(
  transcript: Transcript,
  competitors: readonly Competitor[] = COMPETITORS,
): Measures {
  const words = wordsBySpeaker(transcript);
  const monologue = longestRepMonologue(transcript);
  const base = {
    repWords: words.rep,
    prospectWords: words.prospect,
    repTalkShare: repTalkShare(transcript),
    repQuestions: countRepQuestions(transcript),
    longestRepMonologueWords: monologue.words,
    longestRepMonologueTurn: monologue.startTurn,
    competitorMentions: competitorMentions(transcript, competitors),
  };
  // A voicemail or an empty recording has no talk track to miss, so nothing is flagged.
  return { ...base, flags: gradability(transcript).gradable ? measureFlags(base) : [] };
}

// ---------------------------------------------------------------------------
// Can this call be graded at all?
// ---------------------------------------------------------------------------

export type Gradability = { gradable: true } | { gradable: false; reason: string };

/** A voicemail, a failed recording or a one-sided capture is not a conversation to grade. */
export function gradability(transcript: Transcript): Gradability {
  if (transcript.turns.length === 0) return { gradable: false, reason: "The transcript is empty." };
  const words = wordsBySpeaker(transcript);
  if (words.rep === 0) return { gradable: false, reason: "No rep speech was captured." };
  if (words.prospect === 0) {
    return { gradable: false, reason: "No prospect speech was captured (voicemail or one-sided recording)." };
  }
  const total = words.rep + words.prospect;
  if (total < GRADABLE.minTotalWords) {
    return {
      gradable: false,
      reason: `The call has ${total} words; grading needs at least ${GRADABLE.minTotalWords}.`,
    };
  }
  return { gradable: true };
}

// ---------------------------------------------------------------------------
// Evidence quotes
// ---------------------------------------------------------------------------

/**
 * The only differences a "verbatim" quote may have from the transcript:
 * letter case, runs of white space, and curly versus straight quotes and dashes.
 */
export function normalizeText(text: string): string {
  return text
    .normalize("NFKC")
    .replace(/[‘’‚′]/g, "'")
    .replace(/[“”„″]/g, '"')
    .replace(/[‐-―]/g, "-")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** Normalize a quote and drop quotation marks the model wrapped around it. */
export function cleanQuote(quote: string): string {
  return normalizeText(quote)
    .replace(/^["']+/, "")
    .replace(/["']+$/, "")
    .trim();
}

export type QuoteCheck =
  | { ok: true; turn: number; speaker: Speaker; name: string }
  | { ok: false; problem: string };

const WORD_CHAR = /[\p{L}\p{N}]/u;

/** Is `needle` in `haystack`, starting and ending on word boundaries? */
function containsWhole(haystack: string, needle: string): boolean {
  let from = 0;
  for (;;) {
    const at = haystack.indexOf(needle, from);
    if (at === -1) return false;
    const before = at === 0 ? "" : haystack[at - 1]!;
    const after = haystack[at + needle.length] ?? "";
    const startsClean = !WORD_CHAR.test(needle[0]!) || !WORD_CHAR.test(before);
    const endsClean = !WORD_CHAR.test(needle[needle.length - 1]!) || !WORD_CHAR.test(after);
    if (startsClean && endsClean) return true;
    from = at + 1;
  }
}

/**
 * Find a quote inside a single turn. A quote stitched from two turns, shortened
 * with "..." or reworded is not found. Returns the first turn by `preferred`
 * that contains it (a rep who plays the prospect's words back said them too),
 * else the first turn that contains it.
 */
export function findQuote(quote: string, transcript: Transcript, preferred?: Speaker): QuoteCheck {
  const needle = cleanQuote(quote);
  const words = wordCount(needle);
  if (words < QUOTE.minWords) {
    return { ok: false, problem: `The quote has ${words} words; quote at least ${QUOTE.minWords}.` };
  }
  if (words > QUOTE.maxWords) {
    return { ok: false, problem: `The quote has ${words} words; quote at most ${QUOTE.maxWords}.` };
  }
  const matches = transcript.turns
    .map((turn, index) => ({ turn, index }))
    .filter(({ turn }) => containsWhole(normalizeText(turn.text), needle));
  const best = matches.find(({ turn }) => turn.speaker === preferred) ?? matches[0];
  if (best) return { ok: true, turn: best.index + 1, speaker: best.turn.speaker, name: best.turn.name };
  return {
    ok: false,
    problem:
      "The quote is not in the transcript. Copy the words exactly from one turn: " +
      "no rewording, no '...', no joining two turns.",
  };
}

// "May" is also a verb, but every pattern below needs a day number next to the month.
const MONTHS =
  "january|february|march|april|may|june|july|august|september|october|november|december|" +
  "jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec";
const ORDINAL = "(?:st|nd|rd|th)";
// A bare number or "the 3rd" is a date only after one of these: "the 1st thing" is not.
const DATE_PREPOSITION = "(?:on|by|before|until|from)";

// A number followed by "of" or by a counted noun counts things: "2/3 of the team",
// "9/10 failures", "May 10 people". Then it is not a date. The nouns are an explicit
// list: matching any word ending in "s" also rejected real dates such as
// "on 3/12 unless legal objects".
const COUNT_NOUNS =
  "people|persons|users|seats|licen[cs]es|engineers|developers|devs|reps|employees|customers|accounts|teams|" +
  "deploys|deployments|releases|builds|failures|errors|incidents|outages|tickets|requests|bugs|" +
  "servers|services|apps|sites|projects|repos|environments|regions|times|percent|minutes|hours|days|weeks|months|years";
const NOT_A_COUNT = `(?!\\s+(?:of|${COUNT_NOUNS})\\b)`;

const isDay = (value: string | undefined) => Number(value) >= 1 && Number(value) <= 31;
const isMonth = (value: string | undefined) => Number(value) >= 1 && Number(value) <= 12;

const DATE_RULES: { pattern: RegExp; valid?: (match: RegExpMatchArray) => boolean }[] = [
  { pattern: /\b(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/g },
  { pattern: /\btomorrow\b/g },
  // March 12, Mar. 12th. Not "may 10 people join".
  {
    pattern: new RegExp(`\\b(?:${MONTHS})\\b\\.?\\s+(\\d{1,2})${ORDINAL}?\\b${NOT_A_COUNT}`, "g"),
    valid: (m) => isDay(m[1]),
  },
  // 12 March, 3rd of April
  { pattern: new RegExp(`\\b(\\d{1,2})${ORDINAL}?\\s+(?:of\\s+)?(?:${MONTHS})\\b`, "g"), valid: (m) => isDay(m[1]) },
  // on the 16th
  { pattern: new RegExp(`\\b${DATE_PREPOSITION}\\s+the\\s+(\\d{1,2})${ORDINAL}\\b`, "g"), valid: (m) => isDay(m[1]) },
  // on 3/12, by 12/3/2026: month/day or day/month. Never "24/7", never a bare
  // ratio such as "9/10 deploys", and never a count after a preposition such as
  // "by 2/3 of the team" or "from 9/10 failures". Dots are left out: "version 2.5" is not a date.
  {
    pattern: new RegExp(
      `\\b${DATE_PREPOSITION}\\s+(\\d{1,2})\\/(\\d{1,2})(?:\\/(?:\\d{4}|\\d{2}))?\\b(?!\\/)${NOT_A_COUNT}`,
      "g",
    ),
    valid: (m) =>
      !(m[1] === "24" && m[2] === "7") && ((isMonth(m[1]) && isDay(m[2])) || (isDay(m[1]) && isMonth(m[2]))),
  },
  // 2026-03-12
  { pattern: /\b\d{4}-(\d{2})-(\d{2})\b/g, valid: (m) => isMonth(m[1]) && isDay(m[2]) },
];

/**
 * Does the text name a weekday or a calendar date? "Next week" and "soon" do not
 * count, and neither do ratios ("9/10", "24/7", "by 2/3 of the team", "from 9/10 failures"),
 * counts ("may 10 people") or ordinals that are not days ("the 1st thing").
 */
export function containsDate(text: string): boolean {
  const normalized = normalizeText(text);
  return DATE_RULES.some(({ pattern, valid }) =>
    [...normalized.matchAll(pattern)].some((match) => valid === undefined || valid(match)),
  );
}

/** Does the text name one of the customers, as whole words, any case? */
export function namesCustomer(text: string, customers: readonly string[]): boolean {
  const normalized = normalizeText(text);
  return customers.some((customer) => containsWhole(normalized, normalizeText(customer)));
}

// ---------------------------------------------------------------------------
// Scoring
// ---------------------------------------------------------------------------

/** met = all the points, partly = half, not_met = none. */
export function pointsFor(score: Score, maxPoints: number): number {
  if (score === "met") return maxPoints;
  if (score === "partly") return maxPoints / 2;
  return 0;
}

export function bandFor(percent: number): Band {
  if (percent >= BANDS.strong) return "strong";
  if (percent >= BANDS.mixed) return "mixed";
  return "needs_work";
}

export interface Total {
  total: number;
  max: number;
  percent: number;
  band: Band;
}

/** Add up the scores. A criterion with no judgment scores 0; unknown ids are ignored. */
export function computeTotal(
  judgments: readonly Pick<Judgment, "criterionId" | "score">[],
  rubric: readonly Criterion[] = RUBRIC,
): Total {
  let total = 0;
  let max = 0;
  for (const criterion of rubric) {
    max += criterion.points;
    const judgment = judgments.find((candidate) => candidate.criterionId === criterion.id);
    if (judgment) total += pointsFor(judgment.score, criterion.points);
  }
  const exact = max === 0 ? 0 : (total / max) * 100;
  // Band on the exact share, and round the shown percent down, so 79.5% is "79, mixed", never "80, strong".
  return { total, max, percent: Math.floor(exact), band: bandFor(exact) };
}

export interface JudgmentCheck {
  problems: string[];
  /** One entry per rubric criterion that had a usable judgment, in rubric order. */
  criteria: ScoredCriterion[];
}

/**
 * Check the model's judgments against the rubric and the transcript:
 * every criterion judged exactly once, every quote really in the transcript,
 * rep-only criteria quoted from a rep, no "met" on a dated criterion without a
 * date, and no "met" on the customer story unless the quote names a listed customer.
 */
export function checkJudgments(
  transcript: Transcript,
  judgments: readonly Judgment[],
  rubric: readonly Criterion[] = RUBRIC,
  customers: readonly string[] = CUSTOMER_STORIES.map((story) => story.customer),
): JudgmentCheck {
  const problems: string[] = [];
  const criteria: ScoredCriterion[] = [];
  const known = new Set(rubric.map((criterion) => criterion.id));

  for (const judgment of judgments) {
    if (!known.has(judgment.criterionId)) {
      problems.push(`"${judgment.criterionId}" is not a rubric criterion.`);
    }
  }

  for (const criterion of rubric) {
    const matches = judgments.filter((judgment) => judgment.criterionId === criterion.id);
    if (matches.length === 0) {
      problems.push(`${criterion.id}: no judgment given.`);
      continue;
    }
    if (matches.length > 1) {
      problems.push(`${criterion.id}: judged ${matches.length} times; judge it once.`);
      continue;
    }
    const judgment = matches[0]!;
    const hasQuote = judgment.evidenceQuote.trim() !== "";
    let turn: number | null = null;
    let speaker: string | null = null;
    let quoteOk = true;

    if (!hasQuote) {
      if (judgment.score !== "not_met") {
        quoteOk = false;
        problems.push(`${criterion.id}: "${judgment.score}" needs an evidence quote. Without one the score is not_met.`);
      }
    } else {
      const found = findQuote(judgment.evidenceQuote, transcript, criterion.evidenceFrom === "rep" ? "rep" : undefined);
      if (!found.ok) {
        quoteOk = false;
        problems.push(`${criterion.id}: ${found.problem}`);
      } else {
        turn = found.turn;
        speaker = found.name;
        if (criterion.evidenceFrom === "rep" && found.speaker !== "rep" && judgment.score !== "not_met") {
          quoteOk = false;
          problems.push(
            `${criterion.id}: the quote is from the prospect (turn ${found.turn}). ` +
              "This criterion is about what the rep said; quote a rep turn or lower the score.",
          );
        }
        if (criterion.metNeedsDate && judgment.score === "met" && !containsDate(judgment.evidenceQuote)) {
          quoteOk = false;
          problems.push(
            `${criterion.id}: "met" needs a quote that contains the weekday or date. ` +
              "Quote the words with the date, or score it partly.",
          );
        }
        if (criterion.metNeedsCustomer && judgment.score === "met" && !namesCustomer(judgment.evidenceQuote, customers)) {
          quoteOk = false;
          problems.push(
            `${criterion.id}: "met" needs a quote that names a listed customer: ${customers.join(", ")}. ` +
              "Quote the words with the name, or score it partly.",
          );
        }
      }
    }
    if (!quoteOk) continue;

    criteria.push({
      criterionId: criterion.id,
      title: criterion.title,
      score: judgment.score,
      points: pointsFor(judgment.score, criterion.points),
      maxPoints: criterion.points,
      evidenceQuote: judgment.evidenceQuote.trim(),
      evidenceTurn: turn,
      evidenceSpeaker: speaker,
      reasoning: judgment.reasoning.trim(),
    });
  }
  return { problems, criteria };
}

// ---------------------------------------------------------------------------
// Coaching points
// ---------------------------------------------------------------------------

/** Everything a coaching point may be about: each criterion and each measure. */
export function coachingFocuses(rubric: readonly Criterion[] = RUBRIC): string[] {
  return [...rubric.map((criterion) => criterion.id), ...MEASURE_IDS];
}

/** Where this call fell short: criteria not fully met, then flagged measures. */
export function openFocuses(
  judgments: readonly Pick<Judgment, "criterionId" | "score">[],
  measures: Pick<Measures, "flags">,
  rubric: readonly Criterion[] = RUBRIC,
): string[] {
  const open: string[] = [];
  for (const criterion of rubric) {
    const judgment = judgments.find((candidate) => candidate.criterionId === criterion.id);
    if (judgment && judgment.score !== "met") open.push(criterion.id);
  }
  for (const flag of measures.flags) open.push(flag.measure);
  return open;
}

/** A focus id as written by the model, without stray spaces or capitals: " Next_Step" -> "next_step". */
export function canonicalFocus(focus: string): string {
  return focus.trim().toLowerCase();
}

/**
 * Exactly two coaching points, on two different things with different advice,
 * and aimed at where the call fell short: if two or more things are open, both
 * points must be about open ones; if one is open, one point must be about it.
 */
export function checkCoaching(
  points: readonly CoachingPoint[],
  open: readonly string[],
  rubric: readonly Criterion[] = RUBRIC,
): string[] {
  const problems: string[] = [];
  if (points.length !== 2) problems.push(`Give exactly 2 coaching points; got ${points.length}.`);
  const allowed = coachingFocuses(rubric);
  const focuses = points.map((point) => canonicalFocus(point.focus));
  points.forEach((point, index) => {
    if (!allowed.includes(focuses[index]!)) {
      problems.push(`Coaching focus "${point.focus}" is not a criterion id or a measure id.`);
    }
    const words = wordCount(point.advice);
    if (words < ADVICE.minWords || words > ADVICE.maxWords) {
      problems.push(
        `Coaching advice for "${point.focus}" has ${words} words; write ${ADVICE.minWords} to ${ADVICE.maxWords}.`,
      );
    }
  });
  if (points.length === 2 && focuses[0] === focuses[1]) {
    problems.push("The two coaching points have the same focus; pick two different ones.");
  }
  if (points.length === 2 && normalizeText(points[0]!.advice) === normalizeText(points[1]!.advice)) {
    problems.push("The two coaching points have the same advice; write each one for its own focus.");
  }
  const needed = Math.min(2, open.length);
  const onOpen = new Set(focuses.filter((focus) => open.includes(focus))).size;
  if (onOpen < needed) {
    problems.push(
      `${needed} coaching point(s) must be about where this call fell short: ${open.join(", ")}.`,
    );
  }
  return problems;
}

// ---------------------------------------------------------------------------
// The scorecard
// ---------------------------------------------------------------------------

export type ScorecardResult =
  | { ok: true; scorecard: Scorecard }
  | { ok: false; problems: string[]; openFocuses: string[] };

/** Run every check. The scorecard exists only if all of them pass. */
export function buildScorecard(
  transcript: Transcript,
  judgments: readonly Judgment[],
  coachingPoints: readonly CoachingPoint[],
  rubric: readonly Criterion[] = RUBRIC,
  competitors: readonly Competitor[] = COMPETITORS,
): ScorecardResult {
  const gradable = gradability(transcript);
  if (!gradable.gradable) {
    return { ok: false, problems: [`This call cannot be graded. ${gradable.reason}`], openFocuses: [] };
  }
  const measures = computeMeasures(transcript, competitors);
  const checked = checkJudgments(transcript, judgments, rubric);
  const open = openFocuses(judgments, measures, rubric);
  const problems = [...checked.problems, ...checkCoaching(coachingPoints, open, rubric)];
  if (problems.length > 0) return { ok: false, problems, openFocuses: open };

  return {
    ok: true,
    scorecard: {
      callId: transcript.id,
      title: transcript.title,
      date: transcript.date,
      rep: transcript.rep,
      account: transcript.account.name,
      ...computeTotal(judgments, rubric),
      criteria: checked.criteria,
      measures,
      coachingPoints: coachingPoints.map((point) => ({ focus: canonicalFocus(point.focus), advice: point.advice.trim() })),
    },
  };
}

// ---------------------------------------------------------------------------
// What the approver reads
// ---------------------------------------------------------------------------

/**
 * The approval question for save_scorecard. The tool's approval policy runs
 * buildScorecard on the same input first and refuses it in code if any check
 * fails, so a person only ever sees a grading whose quotes were found and whose
 * total was computed here.
 *
 * `scorecard` is the scorecard that policy verified. With it, the prompt names
 * the call (normalized id, title, date), the rep and the account, and lists the
 * measures and their flags. eve builds the prompt synchronously, so when the
 * verified scorecard is not at hand the prompt says so and falls back to the
 * grading the model submitted.
 */
export function approvalPrompt(
  grading: { callId: string; judgments: readonly Judgment[]; coachingPoints: readonly CoachingPoint[] },
  scorecard?: Scorecard,
  rubric: readonly Criterion[] = RUBRIC,
): string {
  const callId = scorecard?.callId ?? grading.callId.trim();
  const { total, max, percent, band } = scorecard ?? computeTotal(grading.judgments, rubric);
  const lines = [
    `Save this scorecard for ${callId} to the CRM?`,
    scorecard === undefined
      ? `Rep, account and measures could not be loaded for this prompt. Open ${callId} to check them before approving.`
      : `${callId}: ${scorecard.title} (${scorecard.date}), rep ${scorecard.rep}, account ${scorecard.account}.`,
    `Total: ${total}/${max} points (${percent}%, ${band}).`,
  ];
  for (const criterion of rubric) {
    const judgment = scorecard
      ? scorecard.criteria.find((candidate) => candidate.criterionId === criterion.id)
      : grading.judgments.find((candidate) => candidate.criterionId === criterion.id);
    const quote = judgment?.evidenceQuote.trim() ?? "";
    lines.push(`- ${criterion.title}: ${judgment?.score ?? "not judged"}.${quote === "" ? "" : ` "${quote}"`}`);
  }
  if (scorecard !== undefined) {
    const { measures } = scorecard;
    const words = measures.repWords + measures.prospectWords;
    lines.push(
      `Measures: the rep spoke ${percentText(words === 0 ? 0 : measures.repWords / words)}% of the words, ` +
        `asked ${measures.repQuestions} questions, longest monologue ${measures.longestRepMonologueWords} words.`,
    );
    if (measures.flags.length === 0) lines.push("Measure flags: none.");
    else {
      lines.push("Measure flags:");
      for (const flag of measures.flags) lines.push(`- ${flag.message}`);
    }
  }
  lines.push("Coaching:");
  const coaching = scorecard?.coachingPoints ?? grading.coachingPoints;
  for (const point of coaching) lines.push(`- ${canonicalFocus(point.focus)}: ${point.advice.trim()}`);
  return lines.join("\n");
}
