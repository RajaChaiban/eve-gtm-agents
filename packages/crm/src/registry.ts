// Picks the connector named by CRM_PROVIDER. Each CRM is one ConnectorDefinition:
// which environment variables it needs, and how to build it from them.
//
// To add a CRM: copy src/connectors/TEMPLATE.ts, fill it in, and add its
// definition to CONNECTORS below (one import, one line).

import { createFixtureConnector } from "./connectors/fixture.ts";
import { createHubSpotConnector } from "./connectors/hubspot.ts";
import { createSalesforceConnector } from "./connectors/salesforce.ts";
import { CrmError } from "./errors.ts";
import type { FetchLike } from "./http.ts";
import type { CrmConnector } from "./types.ts";

export type Env = Readonly<Record<string, string | undefined>>;

/** Things tests (or callers) can inject. Real use passes nothing. */
export interface ConnectorDeps {
  fetch?: FetchLike;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
}

export interface ConnectorDefinition {
  /** The CRM_PROVIDER value, lower case. */
  name: string;
  /**
   * The names of required variables that are missing. Alternatives are
   * written "A or B+C". Never returns or inspects values beyond "set or not".
   */
  missingEnv(env: Env): string[];
  create(env: Env, deps: ConnectorDeps): CrmConnector;
}

const isSet = (env: Env, key: string) => (env[key] ?? "").trim() !== "";
const value = (env: Env, key: string) => {
  const v = (env[key] ?? "").trim();
  return v === "" ? undefined : v;
};
const numberOr = (env: Env, key: string): number | undefined => {
  const n = Number(value(env, key));
  return Number.isFinite(n) && n > 0 ? n : undefined;
};

/** Shared tuning knobs every HTTP connector reads. */
export function httpTuning(env: Env): { timeoutMs?: number; maxRetries?: number } {
  const retries = value(env, "CRM_MAX_RETRIES");
  return {
    timeoutMs: numberOr(env, "CRM_TIMEOUT_MS"),
    maxRetries: retries !== undefined && /^\d+$/.test(retries) ? Number(retries) : undefined,
  };
}

export const fixtureDefinition: ConnectorDefinition = {
  name: "fixture",
  missingEnv: () => [],
  create: () => createFixtureConnector(),
};

export const hubspotDefinition: ConnectorDefinition = {
  name: "hubspot",
  missingEnv: (env) => (isSet(env, "HUBSPOT_ACCESS_TOKEN") ? [] : ["HUBSPOT_ACCESS_TOKEN"]),
  create: (env, deps) =>
    createHubSpotConnector({
      accessToken: value(env, "HUBSPOT_ACCESS_TOKEN") ?? "",
      baseUrl: value(env, "HUBSPOT_BASE_URL"),
      lossReasonProperty: value(env, "HUBSPOT_LOSS_REASON_PROPERTY"),
      ...httpTuning(env),
      ...deps,
    }),
};

export const salesforceDefinition: ConnectorDefinition = {
  name: "salesforce",
  missingEnv: (env) => {
    const missing: string[] = [];
    if (!isSet(env, "SALESFORCE_INSTANCE_URL")) missing.push("SALESFORCE_INSTANCE_URL");
    const hasToken = isSet(env, "SALESFORCE_ACCESS_TOKEN");
    const hasClient = isSet(env, "SALESFORCE_CLIENT_ID") && isSet(env, "SALESFORCE_CLIENT_SECRET");
    if (!hasToken && !hasClient) missing.push("SALESFORCE_ACCESS_TOKEN or SALESFORCE_CLIENT_ID+SALESFORCE_CLIENT_SECRET");
    return missing;
  },
  create: (env, deps) =>
    createSalesforceConnector({
      instanceUrl: value(env, "SALESFORCE_INSTANCE_URL") ?? "",
      accessToken: value(env, "SALESFORCE_ACCESS_TOKEN"),
      clientId: value(env, "SALESFORCE_CLIENT_ID"),
      clientSecret: value(env, "SALESFORCE_CLIENT_SECRET"),
      apiVersion: value(env, "SALESFORCE_API_VERSION"),
      lossReasonField: value(env, "SALESFORCE_LOSS_REASON_FIELD"),
      ...httpTuning(env),
      ...deps,
    }),
};

/** Every CRM this package can connect to. Add yours here. */
export const CONNECTORS: readonly ConnectorDefinition[] = [fixtureDefinition, hubspotDefinition, salesforceDefinition];

/** The CRM_PROVIDER value in use: "fixture" when unset or blank. */
export function selectedProvider(env: Env = process.env): string {
  return (env.CRM_PROVIDER ?? "").trim().toLowerCase() || "fixture";
}

/**
 * The connector CRM_PROVIDER names. Unset or "fixture" gives the in-memory
 * fixture. A named CRM with missing variables throws a CrmError
 * ("not_configured") that lists the variable names, never their values.
 */
export function getCrmConnector(
  env: Env = process.env,
  deps: ConnectorDeps = {},
  connectors: readonly ConnectorDefinition[] = CONNECTORS,
): CrmConnector {
  const name = selectedProvider(env);
  const definition = connectors.find((c) => c.name === name);
  if (!definition) {
    throw new CrmError(
      "not_configured",
      `CRM_PROVIDER="${name}" is not a known CRM. Use one of: ${connectors.map((c) => c.name).join(", ")}.`,
      { provider: name },
    );
  }
  const missing = definition.missingEnv(env);
  if (missing.length > 0) {
    throw new CrmError(
      "not_configured",
      `CRM_PROVIDER=${name} needs these environment variables in .env.local: ${missing.join(", ")}.`,
      { provider: name },
    );
  }
  return definition.create(env, deps);
}
