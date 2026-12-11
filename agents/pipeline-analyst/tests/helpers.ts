// Test helper, not a test: builds an opportunity from a few overrides.

import type { Opportunity } from "../agent/lib/types.ts";

let counter = 0;

export function opp(overrides: Partial<Opportunity> = {}): Opportunity {
  counter += 1;
  return {
    id: `T-${String(counter).padStart(3, "0")}`,
    name: "Test Co - Annual plan",
    account: "Test Co",
    accountDomain: "testco.example",
    owner: "Dana Whitfield",
    stage: "proposal",
    amount: 100_000,
    segment: "mid_market",
    createdDate: "2026-01-10",
    closeDate: "2026-03-20",
    lastActivityDate: "2026-03-10",
    ...overrides,
  };
}
