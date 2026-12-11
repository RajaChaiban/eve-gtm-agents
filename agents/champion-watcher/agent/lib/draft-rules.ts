// Checks on the text the model writes. The tools run them before a person is
// asked to approve anything, and again before anything is recorded.
// Pure functions, tested in tests/draft-rules.test.ts.

import type { ChangeReport } from "./rules.ts";
import { validateAction, validateEmailRecipient } from "./rules.ts";

/** Limits on the alert and the outreach email. Tool descriptions are built from these. */
export const DRAFT_LIMITS = {
  maxAlertWords: 90,
  maxSubjectWords: 7,
  maxBodyWords: 110,
} as const;

const REPLY_PREFIX = /^\s*(re|fwd?)\s*:/i;
const PRICE_OR_DISCOUNT =
  /[$€£¥]\s?\d|\d\s?(usd|eur|gbp|dollars?|euros?|pounds?)\b|\d\s?(%|percent\b)|\bdiscount/i;
const BULLET_LINE = /^\s*([-*•]|\d+[.)])\s/m;

export function countWords(value: string): number {
  return value.split(/\s+/).filter((word) => word !== "").length;
}

/** What is wrong with an alert, one sentence each. Empty means it may go to a person. */
export function checkAlertText(text: string): string[] {
  const words = countWords(text);
  if (words === 0) return ["The alert is empty."];
  if (words > DRAFT_LIMITS.maxAlertWords) {
    return [`The alert has ${words} words; the limit is ${DRAFT_LIMITS.maxAlertWords}.`];
  }
  return [];
}

/** What is wrong with an email draft, one sentence each. Empty means it may go to a person. */
export function checkEmailDraft(subject: string, body: string): string[] {
  const problems: string[] = [];
  const subjectWords = countWords(subject);
  const bodyWords = countWords(body);
  if (subjectWords === 0) problems.push("The subject is empty.");
  if (bodyWords === 0) problems.push("The body is empty.");
  if (subjectWords > DRAFT_LIMITS.maxSubjectWords) {
    problems.push(`The subject has ${subjectWords} words; the limit is ${DRAFT_LIMITS.maxSubjectWords}.`);
  }
  if (bodyWords > DRAFT_LIMITS.maxBodyWords) {
    problems.push(`The body has ${bodyWords} words; the limit is ${DRAFT_LIMITS.maxBodyWords}.`);
  }
  if (REPLY_PREFIX.test(subject)) problems.push('The subject must not start with "Re:" or "Fwd:".');
  if (PRICE_OR_DISCOUNT.test(`${subject}\n${body}`)) {
    problems.push("The email states a price or discount. Leave money and percentages out.");
  }
  if (BULLET_LINE.test(body)) problems.push("The body has a bullet or numbered list. Write sentences.");
  return problems;
}

/**
 * May this outreach email go to a person for approval? The rules must allow
 * OUTREACH, it must go to the work email on file, the alert for the same change
 * must already be recorded (`alertedKeys` comes from the outbox), and the draft
 * must pass checkEmailDraft.
 */
export function checkOutreachEmail(
  report: ChangeReport,
  email: { to: string; subject: string; body: string },
  alertedKeys: ReadonlySet<string>,
): string[] {
  const problems: string[] = [];
  const allowed = validateAction("OUTREACH", report);
  if (!allowed.ok) problems.push(allowed.problem);
  else {
    const recipient = validateEmailRecipient(email.to, report);
    if (!recipient.ok) problems.push(recipient.problem);
  }
  if (!alertedKeys.has(report.changeKey)) {
    problems.push(
      `Post the alert first: no alert for this change of ${report.championId} is recorded, so no email may go out.`,
    );
  }
  problems.push(...checkEmailDraft(email.subject, email.body));
  return problems;
}
