// Fixture implementation of ResearchProvider. Reads ./fixtures.ts only.

import { ACCOUNTS, RETRIEVED_AT, SOURCES } from "./fixtures.ts";
import type { ResearchProvider } from "./providers.ts";
import { normalizeDomain, resolveAccount } from "./rules.ts";

export const fixtureProvider: ResearchProvider = {
  mode: "fixture",
  crm: null,
  async findAccount(query) {
    return resolveAccount(query, Object.values(ACCOUNTS));
  },
  async getDossier(domain) {
    const key = normalizeDomain(domain);
    const account = ACCOUNTS[key];
    if (account === undefined) return null;
    return { account, sources: SOURCES[key] ?? [], retrievedAt: RETRIEVED_AT };
  },
};
