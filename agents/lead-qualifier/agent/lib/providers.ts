// The seam between the agent and its data sources.
//
// Tools only ever call getLeadDataProvider(). Which provider it returns depends
// on the environment:
//
//   CRM_PROVIDER unset or "fixture"   the fixture provider: invented data from
//                                     ./fixtures.ts, contacts nothing (the default)
//   CRM_PROVIDER=hubspot|salesforce   the CRM provider: reads through @gtm/crm's
//                                     getCrmConnector(); see ./crm-provider.ts
//   + LEAD_ENRICHMENT_PROVIDER=apollo  adds Apollo company enrichment (APOLLO_API_KEY)
//
// A configuration mistake never throws out of here: it returns a provider whose
// every call fails with a LeadDataError("not_configured"), which the tools turn
// into a clear result (and the rules into FOLLOW_UP only).

import { createHash } from "node:crypto";
import { getCrmConnector, selectedProvider, type ConnectorDeps, type CrmConnector, type Env } from "@gtm/crm";
import { createApolloEnrichment, type CompanyEnrichmentSource, type FetchLike } from "./apollo.ts";
import { createCrmLeadProvider } from "./crm-provider.ts";
import { asLeadDataError, LeadDataError } from "./data-errors.ts";
import { fixtureProvider } from "./fixture-provider.ts";
import type { Enrichment, Research } from "./types.ts";

export interface LeadDataProvider {
  /** "fixture": invented data, no CRM. "crm": a real CRM. "unconfigured": every call fails. */
  readonly mode: "fixture" | "crm" | "unconfigured";
  /** The CRM connector for approved writes; null when no real CRM is connected. */
  readonly crm: CrmConnector | null;
  /** Look up the person and company behind an email address. Null fields for "not found"; throws LeadDataError on failure. */
  enrichLead(email: string): Promise<Enrichment>;
  /** Free-text research on a company domain, or null when there is none. Throws LeadDataError on failure. */
  researchCompany(domain: string): Promise<Research | null>;
}

export const ENRICHMENT_PROVIDERS = ["apollo"] as const;

export interface ProviderDeps extends ConnectorDeps {
  /** fetch for the enrichment API (tests inject a mock). */
  enrichmentFetch?: FetchLike;
  /** A ready connector (tests); skips getCrmConnector. */
  connector?: CrmConnector;
}

function unconfigured(error: LeadDataError): LeadDataProvider {
  const fail = async (): Promise<never> => {
    throw error;
  };
  return { mode: "unconfigured", crm: null, enrichLead: fail, researchCompany: fail };
}

function enrichmentFromEnv(env: Env, deps: ProviderDeps): CompanyEnrichmentSource | null {
  const name = (env.LEAD_ENRICHMENT_PROVIDER ?? "").trim().toLowerCase();
  if (name === "" || name === "none") return null;
  if (name !== "apollo") {
    throw new LeadDataError(
      "not_configured",
      "enrichment",
      `LEAD_ENRICHMENT_PROVIDER="${name}" is not supported. Use one of: ${ENRICHMENT_PROVIDERS.join(", ")}, or leave it unset.`,
    );
  }
  const timeout = Number(env.LEAD_ENRICHMENT_TIMEOUT_MS);
  return createApolloEnrichment({
    apiKey: env.APOLLO_API_KEY ?? "",
    baseUrl: env.APOLLO_BASE_URL?.trim() || undefined,
    timeoutMs: Number.isFinite(timeout) && timeout > 0 ? timeout : undefined,
    fetch: deps.enrichmentFetch,
  });
}

/** Build the provider the environment asks for. Never throws. */
export function createLeadDataProvider(env: Env = process.env, deps: ProviderDeps = {}): LeadDataProvider {
  const crmName = selectedProvider(env);
  const enrichmentName = (env.LEAD_ENRICHMENT_PROVIDER ?? "").trim();
  if (crmName === "fixture" && !deps.connector) {
    if (enrichmentName !== "" && enrichmentName.toLowerCase() !== "none") {
      // Enrichment without a CRM would treat every existing customer as a new lead.
      return unconfigured(
        new LeadDataError(
          "not_configured",
          "enrichment",
          "LEAD_ENRICHMENT_PROVIDER needs a real CRM (CRM_PROVIDER=hubspot or salesforce) to know who is already a customer.",
        ),
      );
    }
    return fixtureProvider;
  }
  try {
    const connector = deps.connector ?? getCrmConnector(env, deps);
    return createCrmLeadProvider(connector, { enrichment: enrichmentFromEnv(env, deps) });
  } catch (error) {
    return unconfigured(asLeadDataError(error, "crm"));
  }
}

const PROVIDER_ENV_KEYS = [
  "CRM_PROVIDER",
  "LEAD_ENRICHMENT_PROVIDER",
  "APOLLO_API_KEY",
  "APOLLO_BASE_URL",
  "LEAD_ENRICHMENT_TIMEOUT_MS",
  "HUBSPOT_ACCESS_TOKEN",
  "SALESFORCE_INSTANCE_URL",
  "SALESFORCE_ACCESS_TOKEN",
  "SALESFORCE_CLIENT_ID",
] as const;
let cached: { key: string; provider: LeadDataProvider } | null = null;

/**
 * The provider for this process. Built once and reused (its caches and the
 * CRM token live in it); rebuilt only when a relevant variable changes.
 */
export function getLeadDataProvider(): LeadDataProvider {
  const key = PROVIDER_ENV_KEYS.map((name) => process.env[name] ?? "").join("\u0000");
  if (cached?.key !== key) cached = { key, provider: createLeadDataProvider(process.env) };
  return cached.provider;
}
