// Fixture implementation of ChampionDataProvider. Reads ./fixtures.ts only.

import { CHAMPIONS, COMPANY_PROFILES, CRM_ACCOUNTS, DOMAIN_ALIASES, EMPLOYMENT } from "./fixtures.ts";
import type { ChampionDataProvider } from "./providers.ts";
import { canonicalDomain } from "./rules.ts";

export const fixtureProvider: ChampionDataProvider = {
  async listChampions() {
    return [...CHAMPIONS];
  },
  async currentEmployment(championId) {
    return EMPLOYMENT[championId.trim()] ?? null;
  },
  async companyProfile(domain) {
    return COMPANY_PROFILES[canonicalDomain(domain, DOMAIN_ALIASES)] ?? null;
  },
  async crmAccount(domain) {
    return CRM_ACCOUNTS[canonicalDomain(domain, DOMAIN_ALIASES)] ?? null;
  },
  async domainAliases() {
    return DOMAIN_ALIASES;
  },
};
