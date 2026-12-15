// The seam between the agent and its research sources.
//
// Tools only ever call getResearchProvider(). Which provider it returns depends
// on the environment:
//
//   CRM_PROVIDER unset or "fixture"   the fixture provider: invented data from
//                                     ./fixtures.ts, contacts nothing (the default)
//   CRM_PROVIDER=hubspot|salesforce   the CRM provider: reads the account, its
//                                     deals and activities through @gtm/crm's
//                                     getCrmConnector(); see ./crm-provider.ts
//
// A configuration mistake never throws out of here: it returns a provider whose
// every call throws the configuration error, which the tools turn into a fixed
// message (see errors.ts). A real provider must give every source a stable id.

import { getCrmConnector, selectedProvider, type ConnectorDeps, type CrmConnector, type Env } from "@gtm/crm";
import { createCrmResearchProvider } from "./crm-provider.ts";
import { fixtureProvider } from "./fixture-provider.ts";
import type { AccountMatch, Dossier } from "./types.ts";

export interface ResearchProvider {
  /** "fixture": invented data, no CRM. "crm": a real CRM. "unconfigured": every call fails. */
  readonly mode: "fixture" | "crm" | "unconfigured";
  /** The CRM connector notes are written to; null when no real CRM is connected. */
  readonly crm: CrmConnector | null;
  /** Resolve a typed domain, URL, email or company name. Never throws for "not found". */
  findAccount(query: string): Promise<AccountMatch>;
  /** Every source held on one account domain, or null when the domain is unknown. */
  getDossier(domain: string): Promise<Dossier | null>;
}

export interface ProviderDeps extends ConnectorDeps {
  /** A ready connector (tests); skips getCrmConnector. */
  connector?: CrmConnector;
}

function unconfigured(error: unknown): ResearchProvider {
  const fail = async (): Promise<never> => {
    throw error;
  };
  return { mode: "unconfigured", crm: null, findAccount: fail, getDossier: fail };
}

/** Build the provider the environment asks for. Never throws. */
export function createResearchProvider(env: Env = process.env, deps: ProviderDeps = {}): ResearchProvider {
  if (selectedProvider(env) === "fixture" && !deps.connector) return fixtureProvider;
  try {
    return createCrmResearchProvider(deps.connector ?? getCrmConnector(env, deps));
  } catch (error) {
    return unconfigured(error);
  }
}

const PROVIDER_ENV_KEYS = [
  "CRM_PROVIDER",
  "HUBSPOT_ACCESS_TOKEN",
  "HUBSPOT_BASE_URL",
  "SALESFORCE_INSTANCE_URL",
  "SALESFORCE_ACCESS_TOKEN",
  "SALESFORCE_CLIENT_ID",
  "SALESFORCE_CLIENT_SECRET",
] as const;
let cached: { key: string; provider: ResearchProvider } | null = null;

/**
 * The provider for this process. Built once and reused (a CRM token lives in
 * it); rebuilt only when a relevant variable changes.
 */
export function getResearchProvider(): ResearchProvider {
  const key = JSON.stringify(PROVIDER_ENV_KEYS.map((name) => process.env[name] ?? ""));
  if (cached?.key !== key) cached = { key, provider: createResearchProvider(process.env) };
  return cached.provider;
}
