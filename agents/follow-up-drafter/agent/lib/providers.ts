// The seam between the agent and its data sources.
//
// Tools only ever call getThreadProvider(). With CRM_PROVIDER unset or "fixture"
// it returns the fixture provider, which reads invented data from ./fixtures.ts
// and contacts nothing. With CRM_PROVIDER=hubspot or salesforce it returns a
// provider that reads through the shared connector (@gtm/crm, see
// ./crm-provider.ts). No tool or rule changes between the two.

import { CrmError, getCrmConnector, selectedProvider, type ConnectorDeps, type Env } from "@gtm/crm";
import { crmThreadProvider, isValidTimeZone } from "./crm-provider.ts";
import { fixtureProvider } from "./fixture-provider.ts";
import type { Lead, LeadThread } from "./types.ts";

/** What the provider is told about an email after a person approved it and it was recorded. */
export interface SentEmailLog {
  outboxId: string;
  followUpNumber: number;
  subject: string;
  body: string;
  /** YYYY-MM-DD. */
  date: string;
}

export interface ThreadProvider {
  /**
   * The lead and every recorded touch for an email address, or null when unknown.
   * Never throws for "not found"; may throw when the source is down or misconfigured.
   */
  getThread(email: string): Promise<LeadThread | null>;
  /** Today's date as YYYY-MM-DD. The clock is behind the interface so the rules stay pure. */
  today(): string;
  /**
   * Optional: record an approved, recorded follow-up in the source (a CRM note).
   * Returns null when there is nowhere to record it. May throw.
   */
  logSentEmail?(lead: Lead, email: SentEmailLog): Promise<{ noteId: string } | null>;
}

/** A provider whose every read fails with the same error, so a bad setup is reported by the tools, not at import. */
function failingProvider(error: unknown): ThreadProvider {
  return {
    async getThread() {
      throw error;
    },
    today() {
      return new Date().toISOString().slice(0, 10);
    },
  };
}

/**
 * The provider for this environment.
 * - CRM_PROVIDER unset or "fixture": the agent's own fixtures (the CRM package's fixture
 *   connector holds no data, so it is not used here).
 * - CRM_PROVIDER=<crm>: the shared connector. HARBOR_TIMEZONE (IANA, default UTC) decides
 *   which calendar day a timestamp falls on; HARBOR_TODAY (YYYY-MM-DD) fixes the date.
 */
export function getThreadProvider(env: Env = process.env, deps: ConnectorDeps = {}): ThreadProvider {
  const provider = selectedProvider(env);
  if (provider === "fixture") return fixtureProvider;
  const timeZone = (env.HARBOR_TIMEZONE ?? "").trim() || "UTC";
  if (!isValidTimeZone(timeZone)) {
    return failingProvider(
      new CrmError("not_configured", "HARBOR_TIMEZONE is not a known IANA time zone (for example Europe/Berlin).", { provider }),
    );
  }
  // One connector per process and setting, so a Salesforce token is not fetched on every call.
  const key = [provider, timeZone, env.HARBOR_TODAY ?? ""].join("|");
  const useCache = env === process.env && deps.fetch === undefined;
  if (useCache && cached?.key === key) return cached.provider;
  let result: ThreadProvider;
  try {
    result = crmThreadProvider(getCrmConnector(env, deps), { timeZone, today: env.HARBOR_TODAY });
  } catch (error) {
    // Not cached: the setup may be fixed without a restart.
    return failingProvider(error);
  }
  if (useCache) cached = { key, provider: result };
  return result;
}

let cached: { key: string; provider: ThreadProvider } | null = null;
