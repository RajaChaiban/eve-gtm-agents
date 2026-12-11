// The seam between the agent and its data sources.
//
// Tools only ever call getLeadDataProvider(). Today it returns the fixture
// provider, which reads invented data from ./fixtures.ts and contacts nothing.
// To use a real enrichment or research vendor, write another object that
// implements LeadDataProvider and return it here; no tool or rule changes.

import { fixtureProvider } from "./fixture-provider.ts";
import type { Enrichment, Research } from "./types.ts";

export interface LeadDataProvider {
  /** Look up the person and company behind an email address. Never throws for "not found". */
  enrichLead(email: string): Promise<Enrichment>;
  /** Free-text research on a company domain, or null when there is none. */
  researchCompany(domain: string): Promise<Research | null>;
}

export function getLeadDataProvider(): LeadDataProvider {
  return fixtureProvider;
}
