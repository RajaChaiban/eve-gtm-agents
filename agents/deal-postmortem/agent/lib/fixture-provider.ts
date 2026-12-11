// Fixture implementation of DealDataProvider. Reads ./fixtures.ts only.

import { DEALS } from "./fixtures.ts";
import type { DealDataProvider } from "./providers.ts";
import { normalizeOpportunityId } from "./rules.ts";

export const fixtureProvider: DealDataProvider = {
  async getDeal(opportunityId) {
    const id = normalizeOpportunityId(opportunityId);
    if (id === null) return null;
    return DEALS.find((deal) => deal.id === id) ?? null;
  },
};
