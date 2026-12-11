// The seam between the agent and its data sources.
//
// Tools only ever call getThreadProvider(). Today it returns the fixture
// provider, which reads invented data from ./fixtures.ts and contacts nothing.
// To use a real CRM or mailbox, write another object that implements
// ThreadProvider and return it here; no tool or rule changes.

import { fixtureProvider } from "./fixture-provider.ts";
import type { LeadThread } from "./types.ts";

export interface ThreadProvider {
  /** The lead and every recorded touch for an email address, or null when unknown. Never throws for "not found". */
  getThread(email: string): Promise<LeadThread | null>;
  /** Today's date as YYYY-MM-DD. The clock is behind the interface so the rules stay pure. */
  today(): string;
}

export function getThreadProvider(): ThreadProvider {
  return fixtureProvider;
}
