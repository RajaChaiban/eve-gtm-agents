// The seam between the agent and the CRM it reads from.
//
// Tools only ever call getDealDataProvider(). Today it returns the fixture
// provider, which reads invented deals from ./fixtures.ts and contacts nothing.
// To read a real CRM, write another object that implements DealDataProvider
// and return it here; no tool or rule changes. Writing back is a separate
// seam: see ./crm-writer.ts.

import { fixtureProvider } from "./fixture-provider.ts";
import type { Deal } from "./types.ts";

export interface DealDataProvider {
  /**
   * The deal with its CRM loss reason and every note, email and call snippet
   * attached to it, or null when there is no such opportunity. Never throws
   * for "not found".
   */
  getDeal(opportunityId: string): Promise<Deal | null>;
}

export function getDealDataProvider(): DealDataProvider {
  return fixtureProvider;
}
