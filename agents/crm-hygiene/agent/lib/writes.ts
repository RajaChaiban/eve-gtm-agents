// The two CRM writes, checked against the rules and recorded in one step.
// merge_records and update_record_field call these from execute; their
// approval policies call the check functions alone.
//
// The final check runs inside the outbox's serialised append (a WriteGuard),
// so two calls that each pass on their own, for example opposite merges of one
// pair or two values for one field, cannot both be recorded.

import { loadCurrent } from "./current.ts";
import type { GuardedWriteResult, HygieneOutbox } from "./outbox.ts";
import { otherIdInPair, storedFieldValue, validateFieldUpdate, validateMergeDecision } from "./rules.ts";
import { RECORD_KINDS, type Check, type FieldUpdate, type RecordKind } from "./types.ts";

export interface MergeRequest {
  pairId: string;
  keepId: string;
  reason: string;
}

export type FieldUpdateRequest = FieldUpdate & { reason: string };

/** The merge rules against the CRM as it stands now. An actual merge needs a survivor. */
export async function checkMerge(outbox: HygieneOutbox, input: { pairId: string; keepId: string }): Promise<Check> {
  const { scan } = await loadCurrent(outbox);
  return validateMergeDecision(scan, input.pairId, input.keepId, { allowLeaveBoth: false });
}

/** The field-update rules against the CRM as it stands now, recorded merges and updates applied. */
export async function checkFieldUpdate(outbox: HygieneOutbox, update: FieldUpdate): Promise<Check> {
  return validateFieldUpdate((await loadCurrent(outbox)).live, update);
}

function refused(check: Check): GuardedWriteResult {
  return check.ok
    ? { outcome: "refused", problem: "The request could not be turned into a write.", allowedValues: [] }
    : { outcome: "refused", problem: check.problem, allowedValues: check.allowedValues };
}

/**
 * Record a merge if the rules allow it at the moment of writing. The kind and
 * the discarded record come from the pair id, which the check ties to an open pair.
 */
export async function recordMerge(outbox: HygieneOutbox, id: string, input: MergeRequest): Promise<GuardedWriteResult> {
  const kind = input.pairId.slice(0, Math.max(0, input.pairId.indexOf(":")));
  const discardId = otherIdInPair(input.pairId, input.keepId);
  if (!(RECORD_KINDS as readonly string[]).includes(kind) || discardId === null) {
    return refused(await checkMerge(outbox, input));
  }
  return outbox.recordWrite(
    id,
    { type: "merge", kind: kind as RecordKind, pairId: input.pairId, keepId: input.keepId, discardId, reason: input.reason },
    () => checkMerge(outbox, input),
  );
}

/** Record a field update if the rules allow it at the moment of writing. The value is stored normalised. */
export async function recordFieldUpdate(
  outbox: HygieneOutbox,
  id: string,
  input: FieldUpdateRequest,
): Promise<GuardedWriteResult> {
  const { kind, id: recordId, field, value, reason } = input;
  return outbox.recordWrite(
    id,
    // The normalised form, so the fix does not bring back the mess it removes.
    { type: "field_update", kind, recordId, field, value: storedFieldValue(field, value), reason },
    () => checkFieldUpdate(outbox, { kind, id: recordId, field, value }),
  );
}
