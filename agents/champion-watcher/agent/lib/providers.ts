// The seam between the agent and its data sources.
//
// Tools only ever call getChampionDataProvider(). Today it returns the fixture
// provider, which reads invented data from ./fixtures.ts and contacts nothing.
// To use a real CRM, employment-change vendor or firmographic vendor, write
// another object that implements ChampionDataProvider and return it here; no
// tool or rule changes.

import { fixtureProvider } from "./fixture-provider.ts";
import type { DomainAliases } from "./rules.ts";
import type { Champion, CompanyProfile, CrmAccount, Employment } from "./types.ts";

export interface ChampionDataProvider {
  /** CRM: every champion on file, as recorded at the last check. */
  listChampions(): Promise<Champion[]>;
  /** Employment source: where the person works today, or null when it has no entry. */
  currentEmployment(championId: string): Promise<Employment | null>;
  /** Firmographics for a company domain, or null when there is no profile. */
  companyProfile(domain: string): Promise<CompanyProfile | null>;
  /** CRM: the customer or open-opportunity record for a domain, or null when there is none. */
  crmAccount(domain: string): Promise<CrmAccount | null>;
  /** Old domain -> current domain for companies that rebranded. */
  domainAliases(): Promise<DomainAliases>;
}

export function getChampionDataProvider(): ChampionDataProvider {
  return fixtureProvider;
}
