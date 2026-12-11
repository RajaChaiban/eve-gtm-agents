// The seam between the agent and its data source.
//
// Tools only ever call getPipelineDataProvider(). Today it returns the fixture
// provider, which reads invented data from ./fixtures.ts and contacts nothing.
// To read a real CRM, write another object that implements PipelineDataProvider
// and return it here; no tool, metric or query code changes.
//
// The interface is read-only on purpose: this agent has no way to change a record.

import { fixtureProvider } from "./fixture-provider.ts";
import type { Opportunity, Quota } from "./types.ts";

export interface PipelineDataProvider {
  /**
   * The date every calculation treats as "today", as YYYY-MM-DD. The fixture
   * returns a fixed date. A real provider would return the date of its snapshot.
   */
  asOfDate(): Promise<string>;
  /** Every opportunity, open and closed. */
  listOpportunities(): Promise<readonly Opportunity[]>;
  /** Quotas per owner and calendar quarter. */
  listQuotas(): Promise<readonly Quota[]>;
}

export function getPipelineDataProvider(): PipelineDataProvider {
  return fixtureProvider;
}
