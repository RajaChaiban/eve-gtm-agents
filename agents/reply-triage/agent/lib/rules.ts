// Reply-triage rules that need no judgment.
// Pure functions only: no I/O, no model, no eve imports. Tested in tests/rules.test.ts.
// The model picks the label; everything else on this page is decided here.

import { addDays, nextBusinessDay, parseResumeDate, toDay } from "./dates.ts";
import { LABELS } from "./types.ts";
import type { Label, Lead, LeadChange, Reply, ResumeSource } from "./types.ts";

/** Change the numbers here, not in the prompt. */
export const POLICY = {
  /** Days to pause when an out-of-office reply names no return date. */
  outOfOfficeDefaultDays: 7,
  /** Days to wait when a "not now" reply names no date. */
  notNowDefaultDays: 90,
  /** The longest pause a stated date can set. A later date is cut to this and the approver is told. */
  maxResumeDays: { out_of_office: 90, not_now: 365 },
  /** Harbor's own domain. Addresses on it, or on a subdomain of it, are never a referral. */
  sellerDomain: "harbor.example",
  /** At most this many referral tasks per reply; the rest are counted in a note. */
  maxReferralTasks: 5,
  /** label_reply calls per reply before code refuses more (a relabelling loop). The opt-out still happens first. */
  maxLabelCallsPerReply: 6,
  /** Longest CRM note this agent writes. */
  maxCrmNoteChars: 4000,
} as const;

// ---------------------------------------------------------------------------
// Reading the text
// ---------------------------------------------------------------------------

/** "On Mon, 7 Dec 2026 at 09:12, Nina Brooks <nina@harbor.example> wrote:" */
const ATTRIBUTION = /^on\s.{5,300}\swrote:\s*$/i;
const QUOTE_STARTS = [
  /^-{2,}\s*(?:original|forwarded) message\s*-{2,}\s*$/i,
  /^_{5,}\s*$/,
  /^from:\s.+$/i,
];

/**
 * The part of the body the sender wrote, without the quoted earlier message.
 * Harbor's own emails carry an unsubscribe footer, so opt-out detection must
 * never read the quote.
 *
 * - ">" lines are dropped; text between or under them is kept (bottom-posting).
 * - An "On ... wrote:" line, also when wrapped over two lines, followed by text
 *   with no ">" prefix: everything from there down is the old email.
 * - "Original message", "From:" and underscore separators: everything below is dropped.
 */
export function stripQuotedText(body: string): string {
  const lines = body.replace(/\r\n?/g, "\n").split("\n");
  const kept: string[] = [];
  for (let index = 0; index < lines.length; index++) {
    const trimmed = lines[index]!.trim();
    if (QUOTE_STARTS.some((pattern) => pattern.test(trimmed))) break;
    let attributionEnd = -1;
    if (ATTRIBUTION.test(trimmed)) attributionEnd = index;
    else if (/^on\s/i.test(trimmed) && ATTRIBUTION.test(`${trimmed} ${lines[index + 1]?.trim() ?? ""}`)) {
      attributionEnd = index + 1;
    }
    if (attributionEnd >= 0) {
      const below = lines.slice(attributionEnd + 1).find((line) => line.trim() !== "");
      if (below === undefined || !below.trim().startsWith(">")) break;
      index = attributionEnd;
      continue;
    }
    if (trimmed.startsWith(">")) continue;
    kept.push(lines[index]!);
  }
  return kept.join("\n").trim();
}

/** Nouns that make "remove me from ...", "take me off ..." and "opt out of ..." about outreach. */
const LIST = String.raw`(?:[a-z'-]+\s+){0,3}?(?:lists?|mailings?|database|e-?mails?|messages|distribution|sequences?|contacts?|crm|system|outreach|campaigns?|marketing|newsletters?)\b`;

/** What may follow "unsubscribe" in a request: nothing, me/us, or "from" this sender's mail. */
const UNSUB_TAIL = String.raw`(?=\s*$|\s+(?:me|us|now|please)\b|\s+from\s+(?:this|these|your|all|harbor|it)\b)`;

const OPT_OUT_PATTERNS: { pattern: RegExp; footer?: true }[] = [
  // "unsubscribe" counts only as a request, never as a noun ("our unsubscribe
  // service") or a question about someone else's list ("how do I unsubscribe from X").
  // The whole clause: "Unsubscribe.", "Please unsubscribe."
  { pattern: /(?<=^(?:(?:please|kindly)\s+)?)unsubscribe(?=(?:\s+please)?\s*$)/g, footer: true },
  // "unsubscribe me", "unsubscribe us"
  { pattern: /\bunsubscribe(?=\s+(?:me|us)\b)/g, footer: true },
  // "please unsubscribe", "I want to unsubscribe", "we'd like to unsubscribe from your list"
  {
    pattern: new RegExp(
      String.raw`(?<=\b(?:please|kindly|(?:i|we)(?:'d)?\s+(?:want|wish|need|would\s+like|like)\s+to)\s+)unsubscribe\b${UNSUB_TAIL}`,
      "g",
    ),
    footer: true,
  },
  // "I unsubscribed last month", "we've already unsubscribed"
  // Not "I unsubscribed from Datadog last year": "from" must name this sender's mail.
  { pattern: /(?<=\b(?:i|we)(?:'ve)?\s+(?:(?:have|had|already|just)\s+)*)unsubscribed\b(?!\s+from\s+(?!(?:this|these|your|all|harbor|it)\b))/g },
  // "I clicked your unsubscribe link"
  { pattern: /(?<=\b(?:i|we)(?:'ve)?\s+(?:(?:have|had|already|just)\s+)*clicked\s+(?:on\s+)?(?:the|your)\s+)unsubscribe\b/g },
  { pattern: new RegExp(String.raw`\bopt(?:s|ed|ing)?[\s-]+(?:(?:me|us)[\s-]+out\b|out\b(?=\s*$|\s+(?:now|please)\b|\s+of\s+${LIST}))`, "g") },
  {
    pattern: new RegExp(
      String.raw`\bremove\s+(?:me|us|my\s+(?:name|e-?mail|address)|this\s+(?:e-?mail|address))\b(?=\s*$|\s+(?:now|please|immediately|asap)\b|\s+from\s+${LIST})`,
      "g",
    ),
  },
  { pattern: new RegExp(String.raw`\btake\s+(?:me|us)\s+off\b(?=\s*$|\s+${LIST})`, "g") },
  // "stop emailing me", "stop contacting my team", or the bare request "stop emailing."
  // Not "stop emailing staging logs around".
  {
    pattern:
      /\bstop\s+(?:e-?mailing|contacting|messaging)\b(?=\s*$|\s+(?:me|us|(?:my|our)\s+(?:team|colleagues|staff|company|people|address(?:es)?))\b)/g,
  },
  { pattern: /\bstop\s+(?:sending|writing|mailing)\b(?=\s+(?:to\s+)?(?:me|us|these|this|those|your|e-?mails?|messages)\b)/g },
  { pattern: /\b(?:do\s+not|don't)\s+(?:contact|e-?mail|message|write\s+to)\s+(?:me|us)\b/g },
  { pattern: /\bno\s+(?:more|further)\s+(?:e-?mails?|messages)\b/g },
];

/** "don't unsubscribe me", "I do not want to unsubscribe": the words before a match that cancel it. */
const NEGATED = /\b(?:don't|dont|do not|didn't|did not|never|not)\s+(?:(?:want|need|wish|mean|ask|asking|going)\s+(?:to\s+)?)?$/;
/**
 * A newsletter footer in the sender's own signature: "To unsubscribe from Acme
 * news click here.", "If you wish to unsubscribe, ...". Only a clause that starts
 * this way is a footer; one that merely mentions a link is not.
 */
const FOOTER = /^(?:to|if\s+you(?:'d|\s+would)?\s+(?:like|wish|want)\s+to|you\s+(?:can|may)(?:\s+\w+)?)\s+unsubscribe\b/;

/**
 * The explicit opt-out wording in the sender's own text, or null. It forces an
 * unreviewed suppression, so it is narrow on purpose: an object is required
 * where the verb is common in a deploy-tooling thread ("stop writing deploy
 * scripts", "stop emailing staging logs", "remove me from this thread"),
 * "unsubscribe" counts only as a request or a report that the sender already
 * did it, and a negated or footer match does not count. An indirect opt-out
 * ("lose my address") or a question ("how do I unsubscribe from X") is the model's call.
 */
export function detectOptOut(body: string): string | null {
  const text = stripQuotedText(body).toLowerCase().replace(/[‘’]/g, "'");
  for (const sentence of text.split(/[.!?;\n]+/)) {
    const clause = sentence.trim();
    for (const { pattern, footer } of OPT_OUT_PATTERNS) {
      for (const match of clause.matchAll(pattern)) {
        if (NEGATED.test(clause.slice(0, match.index))) continue;
        if (footer && FOOTER.test(clause)) continue;
        return match[0].replace(/\s+/g, " ");
      }
    }
  }
  return null;
}

const AUTO_SUBJECT = /^\s*(?:automatic reply|auto[\s-]?reply|autoreply|out of (?:the )?office|ooo)\b/i;

/** True when mail headers or the subject say software wrote this, not a person. */
export function isAutoReply(headers: Record<string, string>, subject: string): boolean {
  for (const [name, value] of Object.entries(headers)) {
    const key = name.toLowerCase();
    const text = value.trim().toLowerCase();
    const set = text !== "" && text !== "no" && text !== "false";
    if ((key === "auto-submitted" || key === "x-autoreply" || key === "x-autorespond") && set) return true;
    if (key === "precedence" && (text === "auto_reply" || text === "auto-reply")) return true;
  }
  return AUTO_SUBJECT.test(subject);
}

/** Lower-cased domain of an email address, or null if it is not a usable address. */
export function emailDomain(email: string): string | null {
  const match = /^[^\s@]+@([^\s@]+\.[^\s@]+)$/.exec(email.trim().toLowerCase());
  return match ? match[1]! : null;
}

function isHarbor(domain: string | null): boolean {
  return domain === POLICY.sellerDomain || (domain?.endsWith(`.${POLICY.sellerDomain}`) ?? false);
}

/**
 * Addresses the sender points to in their own text, in order, without
 * duplicates, the sender, or anyone at Harbor.
 */
export function extractReferralEmails(body: string, senderEmail: string): string[] {
  const sender = senderEmail.trim().toLowerCase();
  const found = stripQuotedText(body).toLowerCase().match(/[a-z0-9][a-z0-9._%+-]*@[a-z0-9-]+(?:\.[a-z0-9-]+)+/g) ?? [];
  const referrals: string[] = [];
  for (const email of found) {
    if (email === sender || isHarbor(emailDomain(email))) continue;
    if (!referrals.includes(email)) referrals.push(email);
  }
  return referrals;
}

/**
 * The opt-out wording that forces a suppression, or null. An auto-responder's
 * footer ("to unsubscribe from this list...") is not the person opting out, so
 * it never forces anything; the model may still choose unsubscribe there.
 * Reads no date, so nothing about dates can stop it.
 */
export function optOutPhraseOf(reply: Reply): string | null {
  return isAutoReply(reply.headers, reply.subject) ? null : detectOptOut(reply.body);
}

/** Everything code can tell about a reply without judging what the sender means. */
export interface ReplySignals {
  autoReply: boolean;
  /** The matched wording, or null. Always null for an auto-reply: see optOutPhraseOf. */
  optOutPhrase: string | null;
  /** YYYY-MM-DD the reply says to come back on, or null. */
  statedResumeOn: string | null;
  referralEmails: string[];
}

/** Never throws: an unreadable received time just means no stated date. */
export function readSignals(reply: Reply): ReplySignals {
  return {
    autoReply: isAutoReply(reply.headers, reply.subject),
    optOutPhrase: optOutPhraseOf(reply),
    statedResumeOn: parseResumeDate(stripQuotedText(reply.body), reply.receivedAt)?.resumeOn ?? null,
    referralEmails: extractReferralEmails(reply.body, reply.from),
  };
}

// ---------------------------------------------------------------------------
// Checking the model's label
// ---------------------------------------------------------------------------

/**
 * Labels the hard signals allow. unsubscribe is in every result: no rule here
 * may ever stand between a person and an opt-out.
 */
export function allowedLabels(signals: ReplySignals): Label[] {
  if (signals.optOutPhrase !== null) return ["unsubscribe"];
  if (signals.autoReply) return ["out_of_office", "wrong_person", "unsubscribe"];
  return [...LABELS];
}

export type LabelCheck = { ok: true } | { ok: false; problem: string; allowedLabels: Label[] };

export function validateLabel(label: Label, signals: ReplySignals): LabelCheck {
  const allowed = allowedLabels(signals);
  if (allowed.includes(label)) return { ok: true };
  const problem =
    signals.optOutPhrase !== null
      ? `The sender wrote "${signals.optOutPhrase}". An explicit opt-out is always unsubscribe, whatever else the reply says.`
      : `This is an automatic reply, so no person has answered yet. ${label} needs a person's own words.`;
  return { ok: false, problem, allowedLabels: allowed };
}

/**
 * Must this address go on the do-not-contact list right now, before any approval?
 * Yes when the sender used explicit opt-out wording (even if the model chose
 * another label and is about to be refused), and yes when the model chose unsubscribe.
 */
export function shouldSuppress(label: Label, signals: Pick<ReplySignals, "optOutPhrase">): boolean {
  return label === "unsubscribe" || signals.optOutPhrase !== null;
}

// ---------------------------------------------------------------------------
// Turning a label into a change
// ---------------------------------------------------------------------------

export interface ResumeDate {
  resumeOn: string;
  source: ResumeSource;
}

/** The stated date (capped at the policy maximum) if the reply gave one, otherwise the default wait. */
export function resumeDateFor(
  label: "out_of_office" | "not_now",
  statedResumeOn: string | null,
  receivedAt: string,
): ResumeDate {
  const received = toDay(receivedAt);
  if (statedResumeOn !== null) {
    const cap = nextBusinessDay(addDays(received, POLICY.maxResumeDays[label]));
    return statedResumeOn > cap ? { resumeOn: cap, source: "capped" } : { resumeOn: statedResumeOn, source: "stated" };
  }
  const days = label === "out_of_office" ? POLICY.outOfOfficeDefaultDays : POLICY.notNowDefaultDays;
  return { resumeOn: nextBusinessDay(addDays(received, days)), source: "default" };
}

/**
 * The change one label makes to one lead. `lead.doNotContact` should already
 * include the suppression list. Nothing here can clear do-not-contact.
 */
export function planChange(label: Label, reply: Reply, lead: Lead, signals: ReplySignals = readSignals(reply)): LeadChange {
  const change: LeadChange = { leadEmail: lead.email, label, set: {}, resumeSource: null, tasks: [], notes: [] };
  // A CRM contact can have no owner, or one who has left: the task still names who must act.
  const owner = lead.ownerEmail.trim() || UNASSIGNED_OWNER;

  switch (label) {
    case "interested":
      change.set = { status: "engaged", sequenceState: "stopped", resumeOn: null };
      change.tasks.push(
        `${owner}: reply to ${lead.name} personally by ${nextBusinessDay(addDays(toDay(reply.receivedAt), 1))}.`,
      );
      break;
    case "not_now":
    case "out_of_office": {
      const resume = resumeDateFor(label, signals.statedResumeOn, reply.receivedAt);
      change.set =
        label === "not_now"
          ? { status: "nurture", sequenceState: "paused", resumeOn: resume.resumeOn }
          : { sequenceState: "paused", resumeOn: resume.resumeOn };
      change.resumeSource = resume.source;
      if (resume.source === "default") {
        change.notes.push("The reply names no date the parser could read, so the resume date is the default wait.");
      } else if (resume.source === "capped") {
        const max = POLICY.maxResumeDays[label];
        change.notes.push(`The reply names a date more than ${max} days away, so the resume date is capped at ${max} days.`);
      }
      break;
    }
    case "not_interested":
      change.set = { status: "closed_lost", sequenceState: "stopped", resumeOn: null };
      break;
    case "wrong_person":
      change.set = { status: "wrong_contact", sequenceState: "stopped", resumeOn: null };
      if (signals.referralEmails.length === 0) {
        change.tasks.push(`${owner}: find the right contact at ${lead.company || "this company"}; the reply names none.`);
      }
      // A body stuffed with addresses must not become a wall of tasks.
      for (const email of signals.referralEmails.slice(0, POLICY.maxReferralTasks)) {
        change.tasks.push(
          `${owner}: check ${email} before any outreach. It was not added to a sequence.`,
        );
      }
      if (signals.referralEmails.length > POLICY.maxReferralTasks) {
        change.notes.push(
          `The reply names ${signals.referralEmails.length} addresses; tasks were made for the first ${POLICY.maxReferralTasks} only.`,
        );
      }
      break;
    case "unsubscribe":
      change.set = { status: "unsubscribed", sequenceState: "stopped", doNotContact: true, resumeOn: null };
      change.notes.push("The address is already on the do-not-contact list. Denying this does not undo that.");
      break;
  }

  if (lead.doNotContact && label !== "unsubscribe") {
    // A do-not-contact lead never goes back into a sequence, whatever they wrote,
    // and keeps its status, so a filter on status still sees it as unsubscribed.
    delete change.set.status;
    change.set.sequenceState = "stopped";
    change.set.resumeOn = null;
    change.resumeSource = null;
    change.notes = [
      "This lead is on the do-not-contact list and stays there. Only a person can contact them, and only because they wrote in.",
    ];
  }
  if (owner === UNASSIGNED_OWNER) {
    change.notes.push("The lead has no active owner in the CRM. Assign one so the tasks reach a person.");
  }
  return change;
}

/** Named in tasks when the lead has no active owner. */
export const UNASSIGNED_OWNER = "Unassigned (no active owner)";

const SUMMARY: Record<Label, string> = {
  interested: "status engaged, sequence stopped, a task for the owner to reply personally",
  not_now: "status nurture, sequence paused until the resume date code parsed (or the default wait)",
  not_interested: "status closed_lost, sequence stopped; do-not-contact is not set",
  out_of_office: "sequence paused until the resume date code parsed (or the default wait); status unchanged",
  wrong_person: "status wrong_contact, sequence stopped, a task for the owner per referral address",
  unsubscribe:
    "status unsubscribed, sequence stopped, do-not-contact set. The address is already suppressed; denying does not undo that",
};

/** The approval question: what the approver is agreeing to, built in code. */
export function approvalPrompt(replyId: string, label: Label): string {
  const dnc = label === "unsubscribe" ? "" : " A lead already on do-not-contact keeps its status and stays stopped.";
  return `Apply the "${label}" change from reply ${replyId} to the lead record: ${SUMMARY[label]}.${dnc} It writes exactly the change label_reply returned for this reply.`;
}

const APPLY = "Call apply_lead_update with the same replyId and label. A person approves it before the lead record changes.";

/** What the model does after an accepted label. */
export function nextStepFor(label: Label, leadFound: boolean): string {
  if (!leadFound) {
    return label === "unsubscribe"
      ? "No lead record has this address, so there is nothing to update. The address is on the do-not-contact list. Do not call apply_lead_update; report this."
      : "No lead record has this address, so there is nothing to update. Do not call apply_lead_update; report this.";
  }
  return label === "unsubscribe"
    ? `The address is on the do-not-contact list now; that did not wait for approval. ${APPLY}`
    : APPLY;
}
