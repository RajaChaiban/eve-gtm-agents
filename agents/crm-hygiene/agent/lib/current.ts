// The CRM as the tools see it: the provider's records with the field updates
// and merges already on file applied. Every tool starts here, so none trusts an
// earlier call.

import { getOutbox, type HygieneOutbox } from "./outbox.ts";
import { loadSnapshot } from "./providers.ts";
import { applyRecordedFieldUpdates, applyRecordedMerges, scanCrm } from "./rules.ts";
import type { CrmSnapshot, HygieneScan } from "./types.ts";

export interface CurrentCrm {
  /** What the provider returns with the recorded field updates applied, merged-away records included. */
  snapshot: CrmSnapshot;
  /** The snapshot with the recorded merges applied as well. */
  live: CrmSnapshot;
  scan: HygieneScan;
}

export async function loadCurrent(outbox: HygieneOutbox = getOutbox()): Promise<CurrentCrm> {
  const [provided, merges, updates] = await Promise.all([
    loadSnapshot(),
    outbox.recordedMerges(),
    outbox.recordedFieldUpdates(),
  ]);
  // Field updates first, so an accountId set to an account merged away later follows the merge.
  const snapshot = applyRecordedFieldUpdates(provided, updates);
  return { snapshot, live: applyRecordedMerges(snapshot, merges), scan: scanCrm(snapshot, merges) };
}

/** Why the write tools are refused in a scheduled run. Shown to the model by scan_crm and the approval policy. */
export const SCHEDULED_RUN_NOTE =
  "This is a scheduled run: no person can approve, so merge_records and update_record_field are refused in code.";
