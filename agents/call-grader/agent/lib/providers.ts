// The seam between the agent and the call recorder.
//
// Tools only ever call getCallProvider(). Today it returns the fixture provider,
// which reads invented transcripts from ./fixtures.ts and contacts nothing.
// To read from a real call recorder, write another object that implements
// CallProvider and return it here; no tool or rule changes.

import { fixtureProvider } from "./fixture-provider.ts";
import type { CallSummary, Transcript } from "./types.ts";

export interface CallFilter {
  /** Part of the rep's name, any case. */
  rep?: string;
  /** Part of the account name or its domain, any case. */
  account?: string;
}

export interface CallProvider {
  /** Recorded calls, newest first. An empty list when nothing matches. */
  listCalls(filter?: CallFilter): Promise<CallSummary[]>;
  /** One transcript by id, or null when there is none. Never throws for "not found". */
  getCall(callId: string): Promise<Transcript | null>;
}

export function getCallProvider(): CallProvider {
  return fixtureProvider;
}
