// The checks send_email runs before a person is asked to approve anything.
// Pure functions, tested in tests/email-rules.test.ts.

import type { OutboundEmail, OutboxRecord } from "./outbox.ts";
import { hasHiddenChars } from "./limits.ts";
import { evaluateRules, leadId } from "./rules.ts";
import type { Enrichment, LeadForm } from "./types.ts";

/** Limits on the reply email. The send_email description is built from these. */
export const EMAIL_LIMITS = {
  maxSubjectWords: 8,
  maxBodyWords: 120,
} as const;

const REPLY_PREFIX = /^\s*(re|fwd?)\s*:/i;
// A currency sign or code before a number, a number followed by a currency code or
// word, a number "per/a/" a month, year, seat or user, "<n> off" or "half off", a
// percentage, and the word discount. Prices written in other words pass.
const PRICE_OR_DISCOUNT = new RegExp(
  [
    /[$€£¥]\s?\d/,
    /\b(usd|eur|gbp)\s?\d/,
    /\d\s?(usd|eur|gbp|dollars?|euros?|pounds?)\b/,
    /\b\d+k?\s?(per|a|\/)\s?(month|year|seat|user)\b/,
    /\b(half|\d+) off\b/,
    /\d\s?(%|percent\b)/,
    /\bdiscount/,
  ]
    .map((part) => part.source)
    .join("|"),
  "i",
);
const LINE_BREAK = /[\r\n]/;
// A web link or an email address. The reply needs neither, and a lead's message
// (untrusted text) is the easiest way to get a phishing link into a Harbor email.
const LINK_OR_ADDRESS = /\b(https?|ftp):\/\/|\bwww\.|[^\s@<>()]+@[^\s@<>()]+\.[a-z]{2,}/i;
const BULLET_LINE = /^\s*([-*•]|\d+[.)])\s/m;

function countWords(value: string): number {
  return value.split(/\s+/).filter((word) => word !== "").length;
}

/** What is wrong with a draft, one sentence each. Empty means it may be sent. */
export function checkEmailDraft(subject: string, body: string): string[] {
  const problems: string[] = [];
  const subjectWords = countWords(subject);
  const bodyWords = countWords(body);
  if (subjectWords === 0) problems.push("The subject is empty.");
  if (bodyWords === 0) problems.push("The body is empty.");
  if (subjectWords > EMAIL_LIMITS.maxSubjectWords) {
    problems.push(`The subject has ${subjectWords} words; the limit is ${EMAIL_LIMITS.maxSubjectWords}.`);
  }
  if (bodyWords > EMAIL_LIMITS.maxBodyWords) {
    problems.push(`The body has ${bodyWords} words; the limit is ${EMAIL_LIMITS.maxBodyWords}.`);
  }
  // A line break in a subject is a header-injection shape for a real mail provider
  // and would let a draft fake extra lines in the approval prompt.
  if (LINE_BREAK.test(subject)) problems.push("The subject must be one line.");
  if (REPLY_PREFIX.test(subject)) problems.push('The subject must not start with "Re:" or "Fwd:".');
  if (PRICE_OR_DISCOUNT.test(`${subject}\n${body}`)) {
    problems.push("The email states a price or discount. Leave money and percentages out.");
  }
  if (BULLET_LINE.test(body)) problems.push("The body has a bullet or numbered list. Write sentences.");
  if (LINK_OR_ADDRESS.test(`${subject}\n${body}`)) {
    problems.push("The email contains a link or an email address. Leave them out; a rep adds any link after approval.");
  }
  if (hasHiddenChars(subject) || hasHiddenChars(body)) {
    problems.push("The email contains invisible or text-direction characters. Remove them.");
  }
  return problems;
}

export interface SendRequest {
  leadId: string;
  lead: LeadForm;
  subject: string;
  body: string;
}

export type SendCheck = { ok: true; email: OutboundEmail } | { ok: false; problems: string[] };

/**
 * May this email go to a person for approval? The recipient is never taken
 * from the model: it is the email on the form that the rules were run on.
 * `earlierSend` is an outbox record for this leadId made by another call; one
 * lead gets one reply.
 */
export function checkSend(request: SendRequest, enrichment: Enrichment, earlierSend?: OutboxRecord): SendCheck {
  const problems: string[] = [];
  if (earlierSend) {
    problems.push(
      `A reply to this lead is already recorded (outbox id ${earlierSend.id}). Do not send another; tell the sales team.`,
    );
  }
  if (leadId(request.lead) !== request.leadId) {
    problems.push(
      "The leadId does not match these lead fields. Pass the form exactly as you gave it to enrich_lead, with the leadId it returned.",
    );
  }
  if (enrichment.crm?.doNotContact) {
    problems.push("The CRM marks this person as do-not-contact. No email may be sent; tell the sales team.");
  }
  const rules = evaluateRules(request.lead, enrichment);
  if (!rules.allowedCategories.includes("QUALIFIED")) {
    problems.push(
      `The rules do not allow QUALIFIED for this lead, so it gets no email. ${rules.qualifiedBlockers.join(" ")}`,
    );
  }
  problems.push(...checkEmailDraft(request.subject, request.body));
  if (problems.length > 0) return { ok: false, problems };
  return {
    ok: true,
    email: {
      to: request.lead.email.trim().toLowerCase(),
      leadId: request.leadId,
      subject: request.subject,
      body: request.body,
    },
  };
}

/** The text the approver reads. It carries the whole email, so approval never depends on a preview. */
export function approvalPrompt(email: Pick<OutboundEmail, "to" | "subject" | "body">): string {
  return [
    `Send this email to ${email.to}?`,
    `Subject: ${email.subject}`,
    `Body (${countWords(email.body)} words):`,
    email.body,
  ].join("\n");
}
