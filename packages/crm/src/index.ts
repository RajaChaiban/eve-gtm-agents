// @gtm/crm: one CrmConnector interface, three implementations (fixture,
// HubSpot, Salesforce), picked by CRM_PROVIDER. See ../README.md.

export * from "./types.ts";
export * from "./errors.ts";
export { createFixtureConnector } from "./connectors/fixture.ts";
export type { FixtureConnector, FixtureData, FixtureWrite } from "./connectors/fixture.ts";
export { createHubSpotConnector } from "./connectors/hubspot.ts";
export type { HubSpotConfig } from "./connectors/hubspot.ts";
export { createSalesforceConnector } from "./connectors/salesforce.ts";
export type { SalesforceConfig } from "./connectors/salesforce.ts";
export { collectAll } from "./http.ts";
export type { FetchLike } from "./http.ts";
export { normalizeDomain } from "./fields.ts";
export { CONNECTORS, getCrmConnector, selectedProvider } from "./registry.ts";
export type { ConnectorDefinition, ConnectorDeps, Env } from "./registry.ts";
