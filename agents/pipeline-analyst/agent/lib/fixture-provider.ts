// Fixture implementation of PipelineDataProvider. Reads ./fixtures.ts only.

import { FIXTURE_AS_OF, OPPORTUNITIES, QUOTAS } from "./fixtures.ts";
import type { PipelineDataProvider } from "./providers.ts";

export const fixtureProvider: PipelineDataProvider = {
  async asOfDate() {
    return FIXTURE_AS_OF;
  },
  async listOpportunities() {
    return OPPORTUNITIES;
  },
  async listQuotas() {
    return QUOTAS;
  },
};
