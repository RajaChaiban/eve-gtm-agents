// The session ledger (agent/lib/session.ts) kept in eve's durable per-session
// state. It is written by record_finding's execute and by the
// hooks/finding-ledger.ts hook, and read by the approval policies of both tools.

import { defineState } from "eve/context";
import { emptyLedger, type SessionLedger } from "./session.ts";

export const ledgerState = defineState<SessionLedger>("deal-postmortem.ledger", emptyLedger);

/**
 * The ledger, or null when eve gives this code no session context to read it
 * from. A caller that gets null asks a person or lets execute check again;
 * it never treats a missing ledger as permission.
 */
export function readLedger(): SessionLedger | null {
  try {
    return ledgerState.get();
  } catch {
    return null;
  }
}

export function updateLedger(change: (ledger: SessionLedger) => SessionLedger): void {
  ledgerState.update(change);
}
