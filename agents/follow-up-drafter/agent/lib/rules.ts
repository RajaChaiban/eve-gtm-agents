// Follow-up rules that a spreadsheet formula could check.
// Pure functions only: no I/O, no clock, no model, no eve imports. "Today" is always
// passed in. Tested in tests/rules.test.ts.
// The model never re-derives these; tools compute them and hand over the result.

import { TOUCH_KINDS } from "./types.ts";
import type { Draft, LeadThread, Touch, TouchKind } from "./types.ts";

/** Change the numbers here, not in the prompt. */
export const LIMITS = {
  /** Follow-ups allowed after one unanswered email. */
  maxFollowUps: 3,
  /** Full days that must pass after the last touch of any kind. */
  minGapDays: 4,
  maxBodyWords: 120,
  /** A second cap, so text with no spaces cannot pass as a few long words. */
  maxBodyChars: 1000,
  maxSubjectChars: 80,
  /** A sentence this long or longer may not be copied from an earlier email. */
  minCopiedSentenceWords: 6,
  /** Thread entries read from a CRM per lead. A full page means older history may be missing. */
  maxThreadEntries: 100,
  /** Characters of each email or note shown to the model. Checks always use the full text. */
  maxShownTextChars: 1500,
  /** Follow-ups one session may record, so a runaway loop cannot mail a whole list. */
  maxSendsPerSession: 10,
  /** Longest email address accepted by the tools (RFC 5321 path limit). */
  maxEmailChars: 254,
} as const;

// ---------------------------------------------------------------------------
// Dates. A day is a YYYY-MM-DD string; arithmetic is done in whole UTC days.
// ---------------------------------------------------------------------------

const DAY_MS = 86_400_000;

/** Day number (days since 1970-01-01) for a YYYY-MM-DD string, or null if it is not a real date. */
export function parseDay(date: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const ms = Date.UTC(year, month - 1, day);
  const back = new Date(ms);
  if (back.getUTCFullYear() !== year || back.getUTCMonth() !== month - 1 || back.getUTCDate() !== day) {
    return null;
  }
  return Math.round(ms / DAY_MS);
}

export function formatDay(day: number): string {
  return new Date(day * DAY_MS).toISOString().slice(0, 10);
}

export function addDays(date: string, days: number): string | null {
  const start = parseDay(date);
  return start === null ? null : formatDay(start + days);
}

// ---------------------------------------------------------------------------
// Thread facts
//
// Dates have no time of day, so the record cannot say which of two touches on
// one day came first. Every rule below reads such a tie the cautious way: the
// lead's touch is taken to be the later one.
// ---------------------------------------------------------------------------

const LEAD_ENGAGEMENT: readonly TouchKind[] = ["email_received", "call_held", "meeting_held"];
/** Logged calls and meetings whose outcome the record does not give. */
const UNKNOWN_OUTCOME: readonly TouchKind[] = ["call_logged", "meeting_logged"];

/** True when the lead took part: they wrote back, or a call or meeting was held. */
export function isLeadEngagement(kind: TouchKind): boolean {
  return LEAD_ENGAGEMENT.includes(kind);
}

/** True when the lead took part or may have: a definite engagement, or a logged call or meeting. */
export function mayBeLeadEngagement(kind: TouchKind): boolean {
  return LEAD_ENGAGEMENT.includes(kind) || UNKNOWN_OUTCOME.includes(kind);
}

/**
 * Oldest first, and the same result for any input order. On a shared day Harbor's
 * touches come before the lead's (and before logged calls or meetings), then kind and id
 * decide. Bad dates go last.
 */
export function sortTouches(touches: readonly Touch[]): Touch[] {
  const day = (touch: Touch) => parseDay(touch.date) ?? Number.POSITIVE_INFINITY;
  const rank = (touch: Touch) => (mayBeLeadEngagement(touch.kind) ? 1 : 0);
  return [...touches].sort((a, b) => {
    const dayA = day(a);
    const dayB = day(b);
    if (dayA !== dayB) return dayA < dayB ? -1 : 1;
    return (
      rank(a) - rank(b) ||
      TOUCH_KINDS.indexOf(a.kind) - TOUCH_KINDS.indexOf(b.kind) ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
    );
  });
}

/** The lead's most recent reply, held call or held meeting, or null when there is none. */
export function lastEngagement(touches: readonly Touch[]): Touch | null {
  return (
    sortTouches(touches)
      .filter((touch) => isLeadEngagement(touch.kind))
      .at(-1) ?? null
  );
}

/** The most recent touch that is or may be an engagement (logged calls and meetings included). */
export function lastPossibleEngagement(touches: readonly Touch[]): Touch | null {
  return (
    sortTouches(touches)
      .filter((touch) => mayBeLeadEngagement(touch.kind))
      .at(-1) ?? null
  );
}

/**
 * The lead's last engagement, when Harbor has not emailed them on a later day; otherwise null.
 * A voicemail is not an answer, and an email on the same day does not count as one.
 * A logged call or meeting counts here, because it may have been a conversation.
 */
export function unansweredEngagement(touches: readonly Touch[]): Touch | null {
  const engagement = lastPossibleEngagement(touches);
  if (engagement === null) return null;
  const engagedOn = parseDay(engagement.date) ?? Number.POSITIVE_INFINITY;
  const answered = touches.some(
    (touch) => touch.kind === "email_sent" && (parseDay(touch.date) ?? Number.NEGATIVE_INFINITY) > engagedOn,
  );
  return answered ? null : engagement;
}

/**
 * Follow-ups already sent in the current silent stretch.
 * The stretch starts with the lead's last engagement (or at the start of the thread).
 * The first email in it is the one being followed up; every later email is a follow-up.
 * An email on the day of the engagement is counted, because it may have come after it.
 * Only a definite engagement starts a new stretch: a logged call or meeting that may have
 * been a voicemail or a no-show does not reset the count.
 */
export function countFollowUpsSent(touches: readonly Touch[]): number {
  const engagement = lastEngagement(touches);
  const from = engagement === null ? Number.NEGATIVE_INFINITY : (parseDay(engagement.date) ?? Number.POSITIVE_INFINITY);
  const emails = touches.filter(
    (touch) => touch.kind === "email_sent" && (parseDay(touch.date) ?? Number.POSITIVE_INFINITY) >= from,
  ).length;
  return Math.max(0, emails - 1);
}

// ---------------------------------------------------------------------------
// Eligibility
// ---------------------------------------------------------------------------

export type BlockerCode =
  | "DO_NOT_CONTACT"
  | "BAD_RECORD"
  | "NO_EARLIER_OUTREACH"
  | "LEAD_REPLIED"
  | "MAX_FOLLOW_UPS"
  | "TOO_SOON";

export interface Blocker {
  code: BlockerCode;
  message: string;
}

export interface Eligibility {
  eligible: boolean;
  /** 1, 2 or 3 when eligible; null when blocked. */
  followUpNumber: number | null;
  /** True when this would be the last follow-up the rules allow. */
  isFinalFollowUp: boolean;
  followUpsSent: number;
  lastTouch: { date: string; kind: TouchKind } | null;
  daysSinceLastTouch: number | null;
  /** First day the gap rule allows another touch. Null when the thread is empty or unreadable. */
  earliestDate: string | null;
  /** Empty means eligible. */
  blockers: Blocker[];
}

/** May this lead get a follow-up today, and which number would it be? */
export function checkEligibility(thread: LeadThread, today: string): Eligibility {
  const todayDay = parseDay(today);
  if (todayDay === null) throw new RangeError(`today must be YYYY-MM-DD, got "${today}"`);

  const blockers: Blocker[] = [];
  // A record the rules cannot read is never guessed at. `doNotContact` comes from a CRM,
  // where a missing value is common; only a real `false` means the lead may be contacted.
  const doNotContact: unknown = thread.lead.doNotContact;
  const badDates = thread.touches.filter((touch) => parseDay(touch.date) === null);
  // A kind the rules do not know could be a reply under another name ("email_reply"),
  // so it is not read as a non-engagement.
  const badKinds = thread.touches.filter((touch) => !(TOUCH_KINDS as readonly unknown[]).includes(touch.kind));
  if (typeof doNotContact !== "boolean") {
    blockers.push({
      code: "BAD_RECORD",
      message: "The lead's do-not-contact flag is missing or is not true or false.",
    });
  } else if (doNotContact) {
    const reason = thread.lead.doNotContactReason ? ` Reason on file: ${thread.lead.doNotContactReason}` : "";
    blockers.push({ code: "DO_NOT_CONTACT", message: `The lead is marked do-not-contact.${reason}` });
  }
  if (badDates.length > 0) {
    blockers.push({
      code: "BAD_RECORD",
      message: `The thread record has entries without a valid date: ${badDates.map((touch) => touch.id).join(", ")}.`,
    });
  }
  if (badKinds.length > 0) {
    blockers.push({
      code: "BAD_RECORD",
      message:
        `The thread record has entries of an unknown kind: ${badKinds.map((touch) => `${touch.id} (${String(touch.kind)})`).join(", ")}. ` +
        `Known kinds: ${TOUCH_KINDS.join(", ")}.`,
    });
  }
  // A cut-off history is read only when the lead's last definite engagement is inside it:
  // then the current silent stretch, and so the follow-up count, is fully in view.
  if (thread.incomplete === true && badDates.length === 0 && badKinds.length === 0 && lastEngagement(thread.touches) === null) {
    blockers.push({
      code: "BAD_RECORD",
      message:
        `The thread has more than ${LIMITS.maxThreadEntries} entries and the older ones were not read, ` +
        "so the number of follow-ups already sent is not known. A person should check the record.",
    });
  }
  if (blockers.some((blocker) => blocker.code === "BAD_RECORD")) {
    return {
      eligible: false,
      followUpNumber: null,
      isFinalFollowUp: false,
      followUpsSent: 0,
      lastTouch: null,
      daysSinceLastTouch: null,
      earliestDate: null,
      blockers,
    };
  }

  const sorted = sortTouches(thread.touches);
  const last = sorted.at(-1) ?? null;
  const followUpsSent = countFollowUpsSent(sorted);
  const daysSinceLastTouch = last === null ? null : todayDay - parseDay(last.date)!;
  const earliestDate = last === null ? null : addDays(last.date, LIMITS.minGapDays);
  const unanswered = unansweredEngagement(sorted);

  if (!sorted.some((touch) => touch.kind === "email_sent")) {
    blockers.push({
      code: "NO_EARLIER_OUTREACH",
      message: "Harbor has never emailed this lead, so there is nothing to follow up on.",
    });
  }
  if (unanswered !== null) {
    const sameDay = sorted.some((touch) => touch.kind === "email_sent" && touch.date.trim() === unanswered.date.trim());
    const logged = !isLeadEngagement(unanswered.kind);
    blockers.push({
      code: "LEAD_REPLIED",
      message:
        (logged
          ? `A ${unanswered.kind === "call_logged" ? "call" : "meeting"} is logged on ${unanswered.date} and the record does not say whether the lead took part. ` +
            "Harbor has not emailed them on a later day, so a person should check what happened and answer."
          : `The lead engaged (${unanswered.kind} on ${unanswered.date}) and Harbor has not emailed them on a later day. ` +
            "A person should answer; this is not a silent lead.") +
        (sameDay
          ? " Harbor's email on the same day does not count: the record has dates only, so it cannot show which came first."
          : ""),
    });
  } else if (daysSinceLastTouch !== null && daysSinceLastTouch < LIMITS.minGapDays) {
    blockers.push({
      code: "TOO_SOON",
      message: `The last touch (${last!.kind}) was on ${last!.date}, ${daysSinceLastTouch} day(s) before ${today}. The minimum gap is ${LIMITS.minGapDays} days; the earliest date is ${earliestDate}.`,
    });
  }
  if (followUpsSent >= LIMITS.maxFollowUps) {
    blockers.push({
      code: "MAX_FOLLOW_UPS",
      message: `${followUpsSent} follow-ups have gone unanswered. The limit is ${LIMITS.maxFollowUps}.`,
    });
  }

  const eligible = blockers.length === 0;
  return {
    eligible,
    followUpNumber: eligible ? followUpsSent + 1 : null,
    isFinalFollowUp: eligible && followUpsSent + 1 === LIMITS.maxFollowUps,
    followUpsSent,
    lastTouch: last === null ? null : { date: last.date, kind: last.kind },
    daysSinceLastTouch,
    earliestDate,
    blockers,
  };
}

// ---------------------------------------------------------------------------
// Draft checks
// ---------------------------------------------------------------------------

/** Characters that print nothing: zero-width spaces and joiners, soft hyphen, word joiner, BOM. */
const INVISIBLE = /[\u00ad\u200b-\u200d\u2060\ufeff]/g;

/**
 * Words are runs of letters and digits. An apostrophe joins only an English ending ("don't",
 * "Harbor's", "we'll"); any other character ends a word, so text joined by commas, hyphens,
 * apostrophes or invisible characters is still counted word by word.
 */
export function wordCount(text: string): number {
  return text.match(/[\p{L}\p{N}]+(?:['’](?:s|t|d|m|re|ve|ll)(?![\p{L}\p{N}]))?/giu)?.length ?? 0;
}

/** Lower case, punctuation removed, single spaces. Used to compare sentences. */
export function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence !== "");
}

/** What the thread record must contain for a phrase to be allowed. */
export type ClaimNeeds = "conversation" | "lead_engagement" | "voicemail" | "phone_attempt" | "scheduled_meeting";

export interface UnsupportedClaim {
  /** The words in the draft that make the claim. */
  phrase: string;
  needs: ClaimNeeds;
  message: string;
}

const TALK = "(?:call|meeting|demo|conversation|chat|discussion|catch[- ]?up)";
/** Words that may stand between "our" and "call" without changing what is claimed. */
const TALK_ADJECTIVE =
  "(?:recent|last|earlier|previous|first|initial|intro|introductory|brief|quick|short|great|good|nice|helpful|useful|phone|video|discovery|kickoff)";
const VOICEMAIL = "(?:voicemail|voice\\s?mail|voice\\s+message)";

function patterns(needs: ClaimNeeds, sources: readonly string[]): { needs: ClaimNeeds; pattern: RegExp }[] {
  return sources.map((source) => ({ needs, pattern: new RegExp(source, "gi") }));
}

const CLAIM_PATTERNS: readonly { needs: ClaimNeeds; pattern: RegExp }[] = [
  // A conversation that took place: needs call_held or meeting_held.
  ...patterns("conversation", [
    // "on our call", "after the demo", "per our recent conversation"
    `\\b(?:on|during|after|since|from|following|per|in)\\s+(?:our|the|that)\\s+(?:\\w+\\s+){0,2}${TALK}\\b`,
    // "our call last week", "I enjoyed our recent chat"; not "our demo site"
    `\\b(?:our|my)\\s+(?:${TALK_ADJECTIVE}\\s+){0,2}${TALK}\\b(?!\\s+(?:site|environment|app|project|page|link)\\b)`,
    // "the great call we had"
    `\\bthe\\s+(?:${TALK_ADJECTIVE}\\s+){0,2}${TALK}\\s+(?:that\\s+)?we\\s+had\\b`,
    // "we spoke last week", "when we last talked"
    "\\b(?:(?:when|since|after|as)\\s+)?we\\s+(?:last\\s+|recently\\s+|just\\s+|first\\s+)?(?:spoke|talked|met|chatted)\\b",
    // "great speaking with you", "great to speak with you", "nice to meet you"
    "\\b(?:great|good|nice|lovely|a\\s+pleasure|enjoyed)\\s+(?:to\\s+)?(?:speak|talk|chat|meet)(?:t?ing)?\\s+(?:(?:with|to)\\s+)?you\\b",
    // "thanks for the call", "thank you again for joining the demo"
    `\\bthank(?:s| you)(?:\\s+again)?\\s+for\\s+(?:the|your|our|joining the|hopping on the)\\s+(?:\\w+\\s+){0,2}${TALK}\\b`,
    "\\btaking\\s+the\\s+time\\s+to\\s+(?:meet|speak|talk|chat)\\b",
    // "after speaking with you", "since talking to you"
    "\\b(?:after|since|when|from)\\s+(?:speaking|talking|chatting|meeting)\\s+(?:with\\s+|to\\s+)?you\\b",
    // "thanks for chatting with me", "thanks for hopping on a call"
    "\\bthank(?:s| you)(?:\\s+again)?\\s+for\\s+(?:chatting|speaking|talking|meeting|hopping\\s+on|jumping\\s+on|catching\\s+up)\\b",
    // "great connecting last week", "good catching up"; not an introduction ("glad to connect
    // you with our platform lead") and not an offer ("I'd be glad to connect next week")
    "(?<!\\b(?:would|will|could|i['’]d|we['’]d|i['’]ll|we['’]ll)\\s+(?:also\\s+)?be\\s+)" +
      "\\b(?:great|good|nice|lovely|glad|enjoyed)\\s+(?:to\\s+)?(?:connecting|connect|catching\\s+up|catch\\s+up)\\b" +
      "(?!\\s+(?:you|them|him|her|your\\s+team)\\s+(?:with|to)\\b)",
    // "since we connected on Monday"; not "we connected your repository"
    "\\bwe\\s+(?:last\\s+|recently\\s+|just\\s+|first\\s+)?(?:connected|caught\\s+up)\\b(?!\\s+(?:your|the|it|its|a|an|this|that)\\b)",
    // "glad we got to talk"
    "\\bwe\\s+got\\s+(?:to|the\\s+chance\\s+to)\\s+(?:speak|talk|chat|meet|connect|catch\\s+up)\\b",
    // "hope you enjoyed the demo"
    `\\benjoyed\\s+(?:the|our)\\s+(?:\\w+\\s+){0,2}${TALK}\\b`,
    // "thanks for your time on the phone", "what you said over the phone"
    "\\b(?:your\\s+time|spoke|talked|chatted|said|mentioned|told\\s+(?:me|us))\\s+(?:\\w+\\s+){0,3}?(?:on|over)\\s+the\\s+phone\\b",
  ]),
  // Something the lead said or both sides settled: needs a reply, call or meeting from the lead.
  ...patterns("lead_engagement", [
    "\\bas\\s+(?:we\\s+)?(?:discussed|agreed)\\b",
    "\\bas\\s+we\\s+talked\\s+about\\b",
    "\\byou\\s+(?:agreed|confirmed|mentioned|said|promised|told\\s+(?:me|us))\\b",
  ]),
  // A message left by phone: needs voicemail_left. A held call is not a voicemail.
  ...patterns("voicemail", [
    `\\b(?:left|leaving)\\s+(?:you\\s+)?a\\s+(?:\\w+\\s+)?(?:${VOICEMAIL}|message)\\b`,
    `\\b(?:my|our|the)\\s+(?:\\w+\\s+)?${VOICEMAIL}\\b`,
  ]),
  // A phone attempt: needs voicemail_left or call_held.
  ...patterns("phone_attempt", [
    "\\b(?:tried\\s+(?:calling|phoning|ringing|to\\s+call)|(?:i|we)\\s+(?:called|phoned)|gave\\s+you\\s+a\\s+(?:call|ring))\\b",
  ]),
  // A meeting on the calendar: the thread record cannot hold one, so this is always flagged.
  ...patterns("scheduled_meeting", [
    "\\b(?:our|the)\\s+(?:scheduled|upcoming|booked)\\s+(?:call|meeting|demo)\\b",
    "\\blooking\\s+forward\\s+to\\s+(?:our|the)\\s+(?:\\w+\\s+)?(?:call|meeting|demo)\\b",
    // "I have booked us a meeting", "we scheduled a call"; not the offer "happy to set up a call"
    "\\b(?:i|we|i['’]ve|we['’]ve|have|has|is|are|was|been)\\s+(?:already\\s+|now\\s+|just\\s+)?(?:booked|scheduled|confirmed|set\\s+up|arranged)\\s+(?:\\w+\\s+){0,4}?(?:call|meeting|demo)\\b",
    // "our meeting is confirmed"
    "\\b(?:call|meeting|demo)\\s+(?:is|was|has\\s+been)\\s+(?:now\\s+|all\\s+)?(?:booked|scheduled|confirmed|set|arranged|on\\s+the\\s+calendar|in\\s+the\\s+diary)\\b",
    "\\bsee\\s+you\\s+(?:at|on|then|there|tomorrow|(?:mon|tues|wednes|thurs|fri|satur|sun)day)\\b",
  ]),
];

const CLAIM_MESSAGES: Record<ClaimNeeds, string> = {
  conversation: "the thread record has no call or meeting that was held",
  lead_engagement: "the thread record has no reply, call or meeting from the lead",
  voicemail: "the thread record has no voicemail",
  phone_attempt: "the thread record has no voicemail or call",
  scheduled_meeting: "the thread record cannot show a scheduled call or meeting",
};

function claimSupported(needs: ClaimNeeds, touches: readonly Touch[]): boolean {
  const has = (...kinds: TouchKind[]) => touches.some((touch) => kinds.includes(touch.kind));
  switch (needs) {
    case "conversation":
      return has("call_held", "meeting_held");
    case "lead_engagement":
      return has("email_received", "call_held", "meeting_held");
    case "voicemail":
      return has("voicemail_left");
    case "phone_attempt":
      // A logged call proves a call was made, not that anyone answered.
      return has("voicemail_left", "call_held", "call_logged");
    case "scheduled_meeting":
      return false;
  }
}

/**
 * Phrases that claim a call, meeting, voicemail or agreement the thread record does not show.
 * A phrase list, not understanding: it catches the usual wording and nothing else.
 * Where two phrases overlap, the longer one is reported. Claims come back in text order.
 */
export function findUnsupportedClaims(text: string, touches: readonly Touch[]): UnsupportedClaim[] {
  const flat = text.replace(INVISIBLE, "").replace(/\s+/g, " ");
  const found: { start: number; end: number; phrase: string; needs: ClaimNeeds }[] = [];
  for (const { needs, pattern } of CLAIM_PATTERNS) {
    if (claimSupported(needs, touches)) continue;
    for (const match of flat.matchAll(pattern)) {
      found.push({ start: match.index, end: match.index + match[0].length, phrase: match[0], needs });
    }
  }
  const kept: typeof found = [];
  for (const candidate of [...found].sort((a, b) => b.end - b.start - (a.end - a.start) || a.start - b.start)) {
    if (kept.some((other) => candidate.start < other.end && other.start < candidate.end)) continue;
    kept.push(candidate);
  }
  const claims: UnsupportedClaim[] = [];
  for (const { phrase, needs } of kept.sort((a, b) => a.start - b.start)) {
    if (claims.some((claim) => claim.phrase.toLowerCase() === phrase.toLowerCase())) continue;
    claims.push({ phrase, needs, message: `"${phrase}": ${CLAIM_MESSAGES[needs]}.` });
  }
  return claims;
}

/** Sentences of the draft (6 words or more) that already appear in an email Harbor sent. */
export function findRepeatedSentences(body: string, touches: readonly Touch[]): string[] {
  const earlier = new Set<string>();
  for (const touch of touches) {
    if (touch.kind !== "email_sent" || !touch.body) continue;
    for (const sentence of splitSentences(touch.body)) earlier.add(normalizeText(sentence));
  }
  return splitSentences(body).filter((sentence) => {
    const normalized = normalizeText(sentence);
    return wordCount(normalized) >= LIMITS.minCopiedSentenceWords && earlier.has(normalized);
  });
}

/**
 * Unfilled template slots such as [Name], {{company}} or <first name>.
 * A numbered reference ([1]), a link or address in angle brackets, and "<" or ">" used
 * as comparisons are not slots.
 */
export function findPlaceholders(text: string): string[] {
  return [...text.matchAll(/\[(?!\d+\])[^\]\n]*\]|\{\{[^}\n]*\}\}|<[A-Za-z][A-Za-z _-]*>/g)].map((match) => match[0]);
}

/** Line breaks and other control characters. In a subject they could add a mail header. */
const CONTROL_CHARACTER = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;

export type DraftProblemCode =
  | "NO_SUBJECT"
  | "SUBJECT_TOO_LONG"
  | "SUBJECT_NOT_ONE_LINE"
  | "EMPTY_BODY"
  | "BODY_TOO_LONG"
  | "UNSUPPORTED_CLAIM"
  | "REPEATED_SENTENCE"
  | "PLACEHOLDER"
  | "OPENER"
  | "FILLER_OPENER"
  | "SIGN_OFF"
  | "FINAL_ASKS"
  | "FINAL_NOT_LAST"
  | "FINAL_GUILT";

export interface DraftProblem {
  code: DraftProblemCode;
  message: string;
}

export interface DraftCheck {
  ok: boolean;
  /** The draft with outer spaces removed. This, not the raw input, is what was checked. */
  draft: Draft;
  wordCount: number;
  problems: DraftProblem[];
}

/** What the style rules need to know about this follow-up. */
export interface DraftContext {
  /** The lead's name as the record has it. Empty when the record has none. */
  leadName: string;
  /** True for the last follow-up the rules allow (checkEligibility's isFinalFollowUp). */
  isFinalFollowUp: boolean;
}

/** The only sign-off a draft may end with. */
export const SIGN_OFF = "The Harbor team";

/** Openers that add nothing. Rejected anywhere in the body. */
const FILLER = /\b(?:just\s+checking\s+in|bumping\s+this|circling\s+back)\b/i;

/** Pressure a final note must not apply ("I have tried several times"). */
const GUILT =
  /\b(?:(?:i|we)(?:['’]ve|\s+have)\s+tried\s+(?:\w+\s+){0,2}times|tried\s+(?:several|a\s+few|many|multiple|three|a\s+number\s+of)\s+times|(?:haven['’]t|have\s+not|never)\s+heard\s+back|no\s+response\s+from\s+you|you\s+(?:haven['’]t|have\s+not|never)\s+(?:replied|responded|answered|got\s+back))\b/i;

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** The first word of the lead's name, or "" when the record has no name. */
export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? "";
}

/** True when `word` stands as a whole word in `text`, in any case. */
function hasWord(text: string, word: string): boolean {
  return new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(word)}(?![\\p{L}\\p{N}])`, "iu").test(text);
}

/** The sign-off line, with or without a trailing full stop. */
const SIGN_OFF_LINE = /^the harbor team\.?$/i;

/**
 * The skill's opener, sign-off and final-note rules. Lines are read after
 * invisible characters are removed; blank lines are ignored.
 * - The first line greets the lead by first name, or says "there" ("Hi there")
 *   when the record has no name. No "just checking in", "bumping this" or "circling back".
 * - The last line is exactly "The Harbor team" (a trailing full stop is allowed).
 * - The final follow-up says it is the last (or final) note, asks no question and
 *   does not reproach the lead for not answering.
 */
export function checkStyle(body: string, context: DraftContext): DraftProblem[] {
  const text = body.replace(INVISIBLE, "");
  const lines = text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");
  if (lines.length === 0) return [];
  const problems: DraftProblem[] = [];
  const first = firstName(context.leadName);
  const greeting = lines[0]!;
  if (first !== "" ? !hasWord(greeting, first) : !hasWord(greeting, "there")) {
    problems.push({
      code: "OPENER",
      message:
        first !== ""
          ? `Open with the lead's first name on the first line, for example "Hi ${first},".`
          : `The record has no name for the lead, so open with "Hi there,".`,
    });
  }
  const filler = FILLER.exec(text);
  if (filler !== null) {
    problems.push({ code: "FILLER_OPENER", message: `Remove "${filler[0]}": say the new point instead.` });
  }
  if (lines.length < 2 || !SIGN_OFF_LINE.test(lines.at(-1)!)) {
    problems.push({
      code: "SIGN_OFF",
      message: `End with a line that says only "${SIGN_OFF}". Do not sign as a named person.`,
    });
  }
  if (context.isFinalFollowUp) {
    if (/[?？]/.test(text)) {
      problems.push({ code: "FINAL_ASKS", message: "This is the final follow-up: ask nothing, so no question mark." });
    }
    if (!/\b(?:last|final)\b/i.test(text)) {
      problems.push({
        code: "FINAL_NOT_LAST",
        message: 'This is the final follow-up: say plainly that it is the last note (use the word "last" or "final").',
      });
    }
    const guilt = GUILT.exec(text);
    if (guilt !== null) {
      problems.push({ code: "FINAL_GUILT", message: `Remove "${guilt[0]}": leave the door open without guilt.` });
    }
  }
  return problems;
}

/**
 * Check a draft against the limits, against what the thread record can support,
 * and against the skill's opener, sign-off and final-note rules (checkStyle).
 */
export function checkDraft(draft: Draft, touches: readonly Touch[], context: DraftContext): DraftCheck {
  const subject = draft.subject.trim();
  const body = draft.body.trim();
  const words = wordCount(body);
  const problems: DraftProblem[] = [];

  if (subject === "") {
    problems.push({ code: "NO_SUBJECT", message: "The email has no subject." });
  } else if (CONTROL_CHARACTER.test(subject)) {
    problems.push({
      code: "SUBJECT_NOT_ONE_LINE",
      message: "The subject must be a single line with no line breaks or control characters.",
    });
  } else if (subject.length > LIMITS.maxSubjectChars) {
    problems.push({
      code: "SUBJECT_TOO_LONG",
      message: `The subject is ${subject.length} characters. The limit is ${LIMITS.maxSubjectChars}.`,
    });
  }
  if (body === "") {
    problems.push({ code: "EMPTY_BODY", message: "The email has no body." });
  } else if (words > LIMITS.maxBodyWords || body.length > LIMITS.maxBodyChars) {
    problems.push({
      code: "BODY_TOO_LONG",
      message: `The body is ${words} words and ${body.length} characters. The limits are ${LIMITS.maxBodyWords} words and ${LIMITS.maxBodyChars} characters.`,
    });
  }
  for (const claim of findUnsupportedClaims(`${subject}\n${body}`, touches)) {
    problems.push({ code: "UNSUPPORTED_CLAIM", message: `Remove ${claim.message}` });
  }
  for (const sentence of findRepeatedSentences(body, touches)) {
    problems.push({
      code: "REPEATED_SENTENCE",
      message: `This sentence is copied from an earlier email; say something new: "${sentence}"`,
    });
  }
  for (const placeholder of findPlaceholders(`${subject}\n${body}`)) {
    problems.push({ code: "PLACEHOLDER", message: `Fill in or remove the placeholder ${placeholder}.` });
  }
  problems.push(...checkStyle(body, context));

  return { ok: problems.length === 0, draft: { subject, body }, wordCount: words, problems };
}

// ---------------------------------------------------------------------------
// What the tools tell the model to do next
// ---------------------------------------------------------------------------

export const NEXT_STEP = {
  eligible:
    "Read the thread, load the follow-up-email skill, write the draft, and call check_draft.",
  blocked: "Do not draft or send anything. Tell the user which rules block a follow-up.",
  draftAccepted:
    "Call send_follow_up once with this `to`, this `followUpNumber` and the same subject and body. " +
    "Code checks the call again; if it passes, a person reads the whole email and approves or denies it.",
  draftRejected:
    "Fix every problem listed, then call check_draft again. The claim check reads phrases, not meaning: " +
    "if it flags a sentence that claims no call, meeting or voicemail, reword that sentence.",
} as const;
