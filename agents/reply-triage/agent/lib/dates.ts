// Date rules: find the date a reply says to come back on.
// Pure functions only. Every date is a UTC calendar day written YYYY-MM-DD, and
// "today" is always the day the reply was received, never the system clock.

const MONTHS: Record<string, number> = {
  january: 1, jan: 1,
  february: 2, feb: 2,
  march: 3, mar: 3,
  april: 4, apr: 4,
  may: 5,
  june: 6, jun: 6,
  july: 7, jul: 7,
  august: 8, aug: 8,
  september: 9, sept: 9, sep: 9,
  october: 10, oct: 10,
  november: 11, nov: 11,
  december: 12, dec: 12,
};

// Longest names first, so "january" is tried before "jan".
const MONTH_PATTERN = Object.keys(MONTHS)
  .sort((a, b) => b.length - a.length)
  .join("|");

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

const NUMBER_WORDS: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6,
  seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
};

const DAY_MS = 86_400_000;

/** The UTC calendar day of an ISO timestamp, as YYYY-MM-DD. Throws on text that is not a date. */
export function toDay(iso: string): string {
  const time = Date.parse(iso);
  if (Number.isNaN(time)) throw new Error(`Not a date: ${iso}`);
  return new Date(time).toISOString().slice(0, 10);
}

function dayToTime(day: string): number {
  return Date.parse(`${day}T00:00:00.000Z`);
}

export function addDays(day: string, days: number): string {
  return new Date(dayToTime(day) + days * DAY_MS).toISOString().slice(0, 10);
}

/** 0 is Sunday, 6 is Saturday. */
export function weekdayOf(day: string): number {
  return new Date(dayToTime(day)).getUTCDay();
}

/** The same day if it is Monday to Friday, otherwise the following Monday. */
export function nextBusinessDay(day: string): string {
  const weekday = weekdayOf(day);
  if (weekday === 6) return addDays(day, 2);
  if (weekday === 0) return addDays(day, 1);
  return day;
}

/** YYYY-MM-DD for a real calendar date, or null (for example 31 February). */
export function makeDay(year: number, month: number, dayOfMonth: number): string | null {
  if (month < 1 || month > 12 || dayOfMonth < 1 || dayOfMonth > 31) return null;
  const date = new Date(Date.UTC(year, month - 1, dayOfMonth));
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== dayOfMonth) return null;
  return date.toISOString().slice(0, 10);
}

/** A yearless date this many days in the past is read as past (a stale auto-reply), not as next year. */
const RECENT_PAST_DAYS = 60;

/**
 * A day and month with no year: the next time that date comes round, counting
 * today. A date that passed within the last 60 days returns null instead,
 * because "until 5 December" read on 9 December means a stale reply, not next December.
 */
export function nextOccurrence(month: number, dayOfMonth: number, today: string): string | null {
  const year = Number(today.slice(0, 4));
  const thisYear = makeDay(year, month, dayOfMonth);
  // Across the year boundary: "until 28 December" read on 5 January is last
  // December's date, a stale reply, not this coming December.
  const lastYear = makeDay(year - 1, month, dayOfMonth);
  if (lastYear !== null && recentlyPast(lastYear, today)) return null;
  if (thisYear !== null && thisYear >= today) return thisYear;
  if (thisYear !== null && recentlyPast(thisYear, today)) return null;
  return makeDay(year + 1, month, dayOfMonth);
}

/** True when `day` is before `today` by at most 60 days. */
function recentlyPast(day: string, today: string): boolean {
  return day < today && dayToTime(today) - dayToTime(day) <= RECENT_PAST_DAYS * DAY_MS;
}

/** First day of the quarter after the one `today` is in. */
export function startOfNextQuarter(today: string): string {
  const year = Number(today.slice(0, 4));
  const quarter = Math.floor((Number(today.slice(5, 7)) - 1) / 3) + 1;
  return quarter === 4 ? makeDay(year + 1, 1, 1)! : makeDay(year, quarter * 3 + 1, 1)!;
}

/**
 * What the words in front of a date say about it:
 * - "return": contact is welcome on this day ("back on", "until", "check back on").
 * - "inclusive_end": still away on this day ("through", "to", "after"); resume the day after.
 * - "start": the absence starts here; not a resume date.
 * - "none": a date with nothing that ties it to coming back; ignored.
 */
export type DateCue = "return" | "inclusive_end" | "start" | "none";

const RETURN_WORDS =
  /\b(?:back|return\w*|available|resum\w*|reach(?:ing)? out|follow(?:ing)? up|check(?:ing)? (?:back|in)|circle back|touch base|reconnect|revisit|get in touch|contact (?:me|us)|try (?:me|us))\b/;

/** Words that say the sender is away or busy at the time a phrase names. */
const ABSENCE_WORDS =
  /\b(?:(?:i am|i'm|i'll be|i will be|we are|we're|we'll be|will be|be)\s+(?:\w+\s+)?(?:out|away|off)|leave|vacation|holidays?|travel\w*|offsite|conference|launch\w*|freeze)\b|^\s*(?:out|away|off)\b/;

/** The text of the sentence a position is in. */
function sentenceAt(text: string, start: number, end: number): string {
  const from = Math.max(text.lastIndexOf(".", start - 1), text.lastIndexOf("!", start - 1), text.lastIndexOf("?", start - 1), text.lastIndexOf("\n", start - 1));
  const stops = [".", "!", "?", "\n"].map((stop) => text.indexOf(stop, end)).filter((index) => index >= 0);
  return text.slice(from + 1, stops.length > 0 ? Math.min(...stops) : text.length);
}

/** Classify a date from the text just before it, within its sentence (pass lower-case text). */
export function cueBefore(before: string): DateCue {
  const window = before.slice(-45).split(/[!?\n]|\.\s/).pop() ?? "";
  if (/\b(?:until|till|til)\s+(?:the\s+)?$/.test(window)) return "return";
  if (/(?:\b(?:through|thru|to|after)|[-–—])\s*(?:the\s+)?$/.test(window)) return "inclusive_end";
  const returning = RETURN_WORDS.test(window);
  if (/\b(?:from|since|starting|beginning|as of)\s+(?:the\s+)?$/.test(window)) {
    return returning ? "return" : "start";
  }
  return returning ? "return" : "none";
}


interface Mention {
  start: number;
  end: number;
  /** null for a date that is real text but not usable: past, or not a calendar day. */
  day: string | null;
  /** The last day the phrase covers ("through January" ends on 31 January). Defaults to `day`. */
  lastDay?: string;
  /** "in two weeks", "next quarter", "tomorrow": these name a time on their own. */
  relative: boolean;
  weekday: boolean;
}

type Found = Omit<Mention, "start" | "end">;

function collect(text: string, pattern: RegExp, toMention: (m: RegExpMatchArray) => Found | null, into: Mention[]): void {
  for (const match of text.matchAll(pattern)) {
    const start = match.index ?? 0;
    const end = start + match[0].length;
    if (into.some((other) => start < other.end && other.start < end)) continue;
    const mention = toMention(match);
    if (mention !== null) into.push({ start, end, ...mention });
  }
}

function lastDayOfMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function findMentions(text: string, today: string): Mention[] {
  const mentions: Mention[] = [];
  const [year, month, dayOfMonth] = today.split("-").map(Number) as [number, number, number];
  const absolute = (day: string | null, lastDay?: string): Found => ({ day, lastDay, relative: false, weekday: false });
  const relative = (day: string | null): Found | null => (day === null ? null : { day, relative: true, weekday: false });
  const dated = (y: string | undefined, m: number, d: number) =>
    y === undefined ? nextOccurrence(m, d, today) : makeDay(Number(y), m, d);

  // 2027-01-05
  collect(text, /\b(\d{4})-(\d{2})-(\d{2})\b/g, (m) => absolute(makeDay(Number(m[1]), Number(m[2]), Number(m[3]))), mentions);
  // 5 January, 5th of Jan 2027
  collect(
    text,
    new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${MONTH_PATTERN})\\b\\.?(?:,?\\s+(\\d{4})\\b)?`, "g"),
    (m) => absolute(dated(m[3], MONTHS[m[2]!]!, Number(m[1]))),
    mentions,
  );
  // January 5, Jan 5th, 2027
  collect(
    text,
    new RegExp(`\\b(${MONTH_PATTERN})\\b\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s+(\\d{4})\\b)?`, "g"),
    (m) => absolute(dated(m[3], MONTHS[m[1]!]!, Number(m[2]))),
    mentions,
  );
  // February, mid-January, late March 2027: that day of the month's next occurrence.
  // A yearless month that ended within the last 60 days is past ("back in November"
  // read on 9 December), not next year's. "may" counts only after a preposition,
  // so "we may revisit" is not a date.
  collect(
    text,
    new RegExp(`\\b(?:(early|mid|late)[\\s-]+)?(${MONTH_PATTERN})\\b(?:\\s+(\\d{4})\\b)?`, "g"),
    (m) => {
      if (m[2] === "may" && m[1] === undefined && !/\b(?:in|until|till|after|by|from|through|before)\s+$/.test(text.slice(0, m.index))) {
        return null;
      }
      const target = MONTHS[m[2]!]!;
      const day = m[1] === "mid" ? 15 : m[1] === "late" ? 21 : 1;
      let targetYear = m[3] !== undefined ? Number(m[3]) : year;
      // Across the year boundary: "back in December" read in January is last
      // December, which ended within 60 days, not the December eleven months away.
      if (m[3] === undefined && recentlyPast(makeDay(year - 1, target, lastDayOfMonth(year - 1, target))!, today)) {
        return absolute(null);
      }
      if (m[3] === undefined && makeDay(targetYear, target, day)! <= today) {
        const monthEnd = makeDay(targetYear, target, lastDayOfMonth(targetYear, target))!;
        // "back in December" read on 9 December: the month is under way, so it is
        // today (no future return date), not next December. "through December"
        // still ends on 31 December.
        if (monthEnd >= today) return absolute(today, monthEnd);
        if (recentlyPast(monthEnd, today)) return absolute(null);
        targetYear += 1;
      }
      return absolute(makeDay(targetYear, target, day), makeDay(targetYear, target, lastDayOfMonth(targetYear, target))!);
    },
    mentions,
  );
  // Q2, Q2 2027: the first day of that quarter, the next time it starts. A yearless
  // quarter that ended within the last 60 days is past. Like any named date it
  // needs a cue ("in Q1" after "we renewed" is the past).
  collect(
    text,
    /\bq([1-4])\b(?:\s+(\d{4})\b)?/g,
    (m) => {
      const first = (Number(m[1]) - 1) * 3 + 1;
      let targetYear = m[2] !== undefined ? Number(m[2]) : year;
      // "Q4" read in January: last year's Q4 just ended, so it is past.
      if (m[2] === undefined && recentlyPast(makeDay(year - 1, first + 2, lastDayOfMonth(year - 1, first + 2))!, today)) {
        return absolute(null);
      }
      if (m[2] === undefined && makeDay(targetYear, first, 1)! <= today) {
        const quarterEnd = makeDay(targetYear, first + 2, lastDayOfMonth(targetYear, first + 2))!;
        // "back in Q4" read in December: this quarter, not next year's.
        if (quarterEnd >= today) return absolute(today, quarterEnd);
        if (recentlyPast(quarterEnd, today)) return absolute(null);
        targetYear += 1;
      }
      return absolute(makeDay(targetYear, first, 1), makeDay(targetYear, first + 2, lastDayOfMonth(targetYear, first + 2))!);
    },
    mentions,
  );
  // the 15th: that day of this month, counting today. One that has passed this
  // month is past (a stale reply), not next month's. Only when this month has no
  // such day ("the 31st" in November) is it next month's.
  collect(
    text,
    /\bthe\s+(\d{1,2})(?:st|nd|rd|th)\b/g,
    (m) => {
      const day = Number(m[1]);
      const thisMonth = makeDay(year, month, day);
      if (thisMonth !== null && thisMonth >= today) return absolute(thisMonth);
      if (thisMonth !== null && recentlyPast(thisMonth, today)) return absolute(null);
      return absolute(month === 12 ? makeDay(year + 1, 1, day) : makeDay(year, month + 1, day));
    },
    mentions,
  );
  // in two weeks, in 3 months, in a year
  collect(
    text,
    /\bin\s+(?:about\s+)?(\d{1,3}|a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s+(day|week|month|year)s?\b/g,
    (m) => {
      const count = NUMBER_WORDS[m[1]!] ?? Number(m[1]);
      if (m[2] === "day") return relative(addDays(today, count));
      if (m[2] === "week") return relative(addDays(today, count * 7));
      const months = m[2] === "year" ? count * 12 : count;
      const target = new Date(Date.UTC(year, month - 1 + months, 1));
      const targetYear = target.getUTCFullYear();
      const targetMonth = target.getUTCMonth() + 1;
      return relative(makeDay(targetYear, targetMonth, Math.min(dayOfMonth, lastDayOfMonth(targetYear, targetMonth))));
    },
    mentions,
  );
  // next week / month / quarter / year: the first day of it.
  collect(
    text,
    /\bnext\s+(week|month|quarter|year)\b/g,
    (m) => {
      if (m[1] === "week") return relative(addDays(today, ((8 - weekdayOf(today)) % 7) || 7));
      if (m[1] === "month") return relative(month === 12 ? makeDay(year + 1, 1, 1) : makeDay(year, month + 1, 1));
      if (m[1] === "quarter") return relative(startOfNextQuarter(today));
      return relative(makeDay(year + 1, 1, 1));
    },
    mentions,
  );
  collect(text, /\btomorrow\b/g, () => relative(addDays(today, 1)), mentions);
  // Monday: the next one strictly after today.
  collect(
    text,
    new RegExp(`\\b(${WEEKDAYS.join("|")})\\b`, "g"),
    (m) => {
      const ahead = (WEEKDAYS.indexOf(m[1]!) - weekdayOf(today) + 7) % 7 || 7;
      return { day: addDays(today, ahead), relative: false, weekday: true };
    },
    mentions,
  );

  mentions.sort((a, b) => a.start - b.start);
  // "Monday 5 January": the full date wins and takes over the weekday's position,
  // even when that date is unusable ("until Monday 7 December", already past).
  return mentions.filter((mention, index) => {
    const next = mentions[index + 1];
    if (!mention.weekday || next === undefined || next.weekday || next.relative) return true;
    if (!/^[\s,]*(?:the\s+)?$/.test(text.slice(mention.end, next.start))) return true;
    next.start = mention.start;
    return false;
  });
}

export interface StatedDate {
  /** YYYY-MM-DD, already moved off a weekend. */
  resumeOn: string;
  cue: "return" | "inclusive_end" | "relative";
}

/**
 * The date a reply says outreach may resume, or null when it states none (or
 * when `receivedAt` is not a date: this never throws).
 *
 * In order of preference:
 * 1. The first date with a return cue ("back on", "until", "check back in").
 * 2. The day after the last date with an end cue ("through", "to", "after").
 * 3. The first relative phrase with no cue ("maybe next quarter"), but only when
 *    nothing in its sentence says the sender is away or busy then ("out next week").
 * A date that is not after the day of the reply is ignored.
 */
export function parseResumeDate(text: string, receivedAt: string): StatedDate | null {
  let today: string;
  try {
    today = toDay(receivedAt);
  } catch {
    return null;
  }
  const lower = text.toLowerCase().replace(/[‘’]/g, "'");
  let inclusiveEnd: string | null = null;
  let uncued: string | null = null;
  let previousEnd = 0;
  for (const mention of findMentions(lower, today)) {
    // The cue is read only from the words since the previous date, so "back on
    // 1 December but out again from 24 December" does not lend "back" to the 24th.
    const cue = cueBefore(lower.slice(previousEnd, mention.start));
    previousEnd = mention.end;
    if (mention.day === null) continue;
    if (cue === "return") {
      if (mention.day > today) return { resumeOn: nextBusinessDay(mention.day), cue: "return" };
    } else if (cue === "inclusive_end" && !mention.relative) {
      inclusiveEnd = addDays(mention.lastDay ?? mention.day, 1);
    } else if (
      cue === "none" &&
      mention.relative &&
      uncued === null &&
      mention.day > today &&
      !ABSENCE_WORDS.test(sentenceAt(lower, mention.start, mention.end))
    ) {
      uncued = mention.day;
    }
  }
  if (inclusiveEnd !== null && inclusiveEnd > today) {
    return { resumeOn: nextBusinessDay(inclusiveEnd), cue: "inclusive_end" };
  }
  return uncued === null ? null : { resumeOn: nextBusinessDay(uncued), cue: "relative" };
}
