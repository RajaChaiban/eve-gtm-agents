// Shared types for the call grader. No eve imports here: everything in
// agent/lib is plain TypeScript so it can be unit-tested without a model.

export const SCORES = ["met", "partly", "not_met"] as const;
export type Score = (typeof SCORES)[number];

export type Speaker = "rep" | "prospect";

export interface Turn {
  speaker: Speaker;
  /** The person speaking. A call can have more than one rep or prospect. */
  name: string;
  text: string;
}

export interface Transcript {
  id: string;
  title: string;
  /** Call date, YYYY-MM-DD. */
  date: string;
  /** The Harbor rep who owns the call and gets the coaching. */
  rep: string;
  account: { name: string; domain: string };
  turns: Turn[];
}

export interface CallSummary {
  id: string;
  title: string;
  date: string;
  rep: string;
  account: string;
  turnCount: number;
  gradable: boolean;
}

/** One line of the talk-track rubric. The rubric itself is data in talk-track.ts. */
export interface Criterion {
  id: string;
  title: string;
  /** What "met" looks like. Written for the model and for the rep reading the scorecard. */
  description: string;
  points: number;
  /** "rep": the evidence quote must be something a rep said. */
  evidenceFrom: "rep" | "either";
  /** When true, a "met" score needs a quote that contains a calendar date or weekday. */
  metNeedsDate?: boolean;
  /** When true, a "met" score needs a quote that names a customer from CUSTOMER_STORIES. */
  metNeedsCustomer?: boolean;
}

export interface Competitor {
  name: string;
  /** Every spelling that counts as a mention, the name itself included. */
  aliases: string[];
}

/** The model's verdict on one criterion. Evidence comes first, the score last. */
export interface Judgment {
  criterionId: string;
  /** Verbatim words from one turn of the transcript. May be empty only for not_met. */
  evidenceQuote: string;
  reasoning: string;
  score: Score;
}

export interface CoachingPoint {
  /** A criterion id or a measure id (talk_share, questions, monologue). */
  focus: string;
  advice: string;
}

export interface CompetitorMention {
  name: string;
  total: number;
  byRep: number;
  byProspect: number;
}

export const MEASURE_IDS = ["talk_share", "questions", "monologue"] as const;
export type MeasureId = (typeof MEASURE_IDS)[number];

export interface MeasureFlag {
  measure: MeasureId;
  message: string;
}

export interface Measures {
  repWords: number;
  prospectWords: number;
  /** Rep words divided by all words, 0 to 1, rounded to two decimals for display. 0 for an empty call. */
  repTalkShare: number;
  repQuestions: number;
  longestRepMonologueWords: number;
  /** 1-based turn number where the longest rep monologue starts, or null if no rep spoke. */
  longestRepMonologueTurn: number | null;
  competitorMentions: CompetitorMention[];
  /** Measures outside the talk-track targets. Always empty for a call that cannot be graded. */
  flags: MeasureFlag[];
}

export interface ScoredCriterion {
  criterionId: string;
  title: string;
  score: Score;
  points: number;
  maxPoints: number;
  evidenceQuote: string;
  /** 1-based turn the quote was found in, or null when there is no quote. */
  evidenceTurn: number | null;
  evidenceSpeaker: string | null;
  reasoning: string;
}

export type Band = "strong" | "mixed" | "needs_work";

export interface Scorecard {
  callId: string;
  title: string;
  date: string;
  rep: string;
  account: string;
  total: number;
  max: number;
  percent: number;
  band: Band;
  criteria: ScoredCriterion[];
  measures: Measures;
  coachingPoints: CoachingPoint[];
}
