// The seam between the agent and its research sources.
//
// Tools only ever call getResearchProvider(). Today it returns the fixture
// provider, which reads invented data from ./fixtures.ts and contacts nothing.
// To use real sources (a firmographics vendor, a news search, a jobs feed),
// write another object that implements ResearchProvider and return it here; no
// tool or rule changes. A real provider must give every source a stable id.

import { fixtureProvider } from "./fixture-provider.ts";
import type { AccountMatch, Dossier } from "./types.ts";

export interface ResearchProvider {
  /** Resolve a typed domain, URL, email or company name. Never throws for "not found". */
  findAccount(query: string): Promise<AccountMatch>;
  /** Every source held on one account domain, or null when the domain is unknown. */
  getDossier(domain: string): Promise<Dossier | null>;
}

export function getResearchProvider(): ResearchProvider {
  return fixtureProvider;
}
