// The checks send_follow_up runs before a person is asked, and again before it records.
// Pure functions, tested in tests/send-rules.test.ts.

import type { OutboundEmail, OutboxRecord } from "./outbox.ts";
import { checkDraft, checkEligibility, LIMITS, wordCount } from "./rules.ts";
import type { LeadThread, Touch } from "./types.ts";

/**
 * The lead's thread with every email this agent already sent them added as an
 * email_sent touch. Without this a sent follow-up would not count: the same
 * lead would stay eligible, with the same follow-up number, after each send.
 */
export function withSentEmails(thread: LeadThread, records: readonly OutboxRecord[]): LeadThread {
  const address = thread.lead.email.trim().toLowerCase();
  const sent: Touch[] = records
    .filter((record) => record.to.trim().toLowerCase() === address)
    .map((record) => ({
      id: `outbox:${record.id}`,
      date: record.date,
      kind: "email_sent",
      subject: record.subject,
      body: record.body,
    }));
  return sent.length === 0 ? thread : { lead: thread.lead, touches: [...thread.touches, ...sent] };
}

export interface SendRequest {
  to: string;
  followUpNumber: number;
  subject: string;
  body: string;
}

export type SendCheck = { ok: true; email: OutboundEmail } | { ok: false; problems: string[] };

/**
 * May this email go to a person for approval? Every rule runs again on the
 * current record; nothing trusts an earlier check_follow_up or check_draft call.
 * The recipient written to the outbox is the address on the lead record.
 */
export function checkSend(request: SendRequest, thread: LeadThread | null, today: string): SendCheck {
  if (thread === null) {
    return { ok: false, problems: [`No lead record for ${request.to}. Nothing can be sent.`] };
  }
  const problems: string[] = [];
  const eligibility = checkEligibility(thread, today);
  if (!eligibility.eligible) {
    problems.push(
      `The rules do not allow a follow-up to this lead today. ${eligibility.blockers.map((b) => b.message).join(" ")}`,
    );
  } else if (request.followUpNumber !== eligibility.followUpNumber) {
    problems.push(
      `followUpNumber is ${request.followUpNumber}, but the rules make this follow-up ${eligibility.followUpNumber}.`,
    );
  }
  const draft = checkDraft({ subject: request.subject, body: request.body }, thread.touches, {
    leadName: thread.lead.name,
    isFinalFollowUp: eligibility.isFinalFollowUp,
  });
  problems.push(...draft.problems.map((problem) => problem.message));
  if (problems.length > 0) return { ok: false, problems };
  return {
    ok: true,
    email: {
      to: thread.lead.email.trim().toLowerCase(),
      subject: draft.draft.subject,
      body: draft.draft.body,
      followUpNumber: request.followUpNumber,
      date: today,
    },
  };
}

/** Follow-ups already recorded by one session. Outbox ids are "<session id>:<call id>". */
export function sendsInSession(records: readonly OutboxRecord[], sessionId: string): number {
  return records.filter((record) => record.id.startsWith(`${sessionId}:`)).length;
}

/** A problem when the session has used up its sends, otherwise null. */
export function sessionLimitProblem(records: readonly OutboxRecord[], sessionId: string): string | null {
  const used = sendsInSession(records, sessionId);
  return used >= LIMITS.maxSendsPerSession
    ? `This session has already recorded ${used} follow-ups. The limit is ${LIMITS.maxSendsPerSession} per session; start a new one.`
    : null;
}

/** The text the approver reads. It carries the whole email, so approval never depends on a preview. */
export function approvalPrompt(email: Pick<OutboundEmail, "to" | "subject" | "body" | "followUpNumber">): string {
  return [
    `Send follow-up ${email.followUpNumber} to ${email.to}?`,
    `Subject: ${email.subject}`,
    `Body (${wordCount(email.body)} words):`,
    email.body,
  ].join("\n");
}
