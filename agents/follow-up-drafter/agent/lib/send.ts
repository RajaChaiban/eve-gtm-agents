// The two steps of send_follow_up, with the provider and the outbox passed in so
// they can be tested without eve. Tested in tests/send.test.ts.
//
// 1. checkBeforeApproval: every rule on the current record, plus the per-session
//    limit. A failure is refused before a person is asked.
// 2. recordApprovedSend: the same check again (the record may have changed while the
//    call waited), then the outbox (the audit log, idempotent by id), then, only for a
//    new record, a note in the CRM when the provider has one.

import { loadLeadRecord } from "./lead-record.ts";
import type { Outbox } from "./outbox.ts";
import type { ThreadProvider } from "./providers.ts";
import { checkSend, sessionLimitProblem, type SendCheck, type SendRequest } from "./send-rules.ts";
import { describeSourceFailure, type SourceFailure } from "./source-errors.ts";

export interface SendIds {
  sessionId: string;
  callId: string;
}

export async function checkBeforeApproval(
  request: SendRequest,
  sessionId: string,
  provider: ThreadProvider,
  outbox: Outbox,
): Promise<SendCheck> {
  let record;
  let sent;
  try {
    record = await loadLeadRecord(request.to, provider, outbox);
    sent = await outbox.read();
  } catch (error) {
    const failure = describeSourceFailure(error);
    return { ok: false, problems: [`The lead record could not be read, so nothing can be sent. ${failure.message}`] };
  }
  const limit = sessionLimitProblem(sent, sessionId);
  if (limit !== null) return { ok: false, problems: [limit] };
  return checkSend(request, record.thread, record.today);
}

export type SendResult =
  | {
      sent: true;
      status: "recorded";
      /** True when this call had already been recorded (a replayed step); nothing new was written. */
      replay: boolean;
      id: string;
      to: string;
      followUpNumber: number;
      recordedAt: string;
      /** The CRM note, when the provider keeps one. "failed" means the email is recorded but a person must log it. */
      crmLog: { status: "logged"; noteId: string } | { status: "not_configured" } | { status: "skipped_replay" } | { status: "failed"; error: SourceFailure };
    }
  | { sent: false; problems: string[] };

export async function recordApprovedSend(
  request: SendRequest,
  ids: SendIds,
  provider: ThreadProvider,
  outbox: Outbox,
): Promise<SendResult> {
  const outboxId = `${ids.sessionId}:${ids.callId}`;
  // A replayed step finds its own earlier record (the rules would now say TOO_SOON); report it, write nothing.
  const earlier = (await outbox.read()).find((r) => r.id === outboxId);
  if (earlier !== undefined) {
    return {
      sent: true,
      status: "recorded",
      replay: true,
      id: earlier.id,
      to: earlier.to,
      followUpNumber: earlier.followUpNumber,
      recordedAt: earlier.recordedAt,
      crmLog: { status: "skipped_replay" },
    };
  }
  const check = await checkBeforeApproval(request, ids.sessionId, provider, outbox);
  if (!check.ok) return { sent: false, problems: check.problems };

  const { outcome, record } = await outbox.append(outboxId, check.email);
  if (outcome === "conflict") {
    return { sent: false, problems: [`Outbox id ${record.id} already holds a different email. Nothing was recorded.`] };
  }
  const base = {
    sent: true as const,
    status: "recorded" as const,
    replay: outcome === "already_recorded",
    id: record.id,
    to: record.to,
    followUpNumber: record.followUpNumber,
    recordedAt: record.recordedAt,
  };
  if (outcome === "already_recorded") return { ...base, crmLog: { status: "skipped_replay" } };
  if (provider.logSentEmail === undefined) return { ...base, crmLog: { status: "not_configured" } };

  try {
    const thread = await provider.getThread(record.to);
    const logged =
      thread === null
        ? null
        : await provider.logSentEmail(thread.lead, {
            outboxId: record.id,
            followUpNumber: record.followUpNumber,
            subject: record.subject,
            body: record.body,
            date: record.date,
          });
    return { ...base, crmLog: logged === null ? { status: "not_configured" } : { status: "logged", noteId: logged.noteId } };
  } catch (error) {
    // The email is already in the outbox. A note is never retried blindly: a person logs it by hand.
    return { ...base, crmLog: { status: "failed", error: describeSourceFailure(error) } };
  }
}
