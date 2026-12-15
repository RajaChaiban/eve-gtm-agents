// Optional company enrichment through Apollo's Organization Enrichment API.
// Selected with LEAD_ENRICHMENT_PROVIDER=apollo and APOLLO_API_KEY; see the README.
//
// Verified against Apollo's API reference (docs.apollo.io, "Organization
// Enrichment"), December 2026:
//   GET https://api.apollo.io/api/v1/organizations/enrich?domain=<bare domain>
//   header x-api-key: <key>
//   200 -> { organization: { name, estimated_num_employees, industry, keywords[],
//                            short_description, technology_names[] } }
//   401 invalid key, 403 endpoint not on the plan, 422 no identifier, 429 rate limit.
//   One credit per company. Rate limits depend on the Apollo plan.
// Not verified against a live account: the shape of a "no match" answer (an
// empty or missing `organization` is read as not found) and how often the
// keyword lists carry the signals the mapping below looks for.
//
// Only company data is requested. No person is looked up, so no personal data
// about the lead leaves Harbor through this provider.

import { LeadDataError } from "./data-errors.ts";
import { cleanList, cleanText, TEXT_LIMITS } from "./limits.ts";
import type { Company, Research } from "./types.ts";

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface ApolloConfig {
  apiKey: string;
  baseUrl?: string;
  timeoutMs?: number;
  fetch?: FetchLike;
}

/** Company facts from the enrichment API. Unknown stays unknown: the rules treat it as a blocker. */
export interface CompanyFacts {
  name: string;
  employees: number | null;
  industry: string;
  businessModel: Company["businessModel"];
  sellsSoftware: boolean | null;
  hasWebProduct: boolean | null;
  research: Research;
}

export interface CompanyEnrichmentSource {
  readonly name: string;
  /** Facts for a bare domain, or null when the vendor has no match. Throws LeadDataError. */
  lookup(domain: string): Promise<CompanyFacts | null>;
}

export const APOLLO_DEFAULT_BASE_URL = "https://api.apollo.io";
export const APOLLO_DEFAULT_TIMEOUT_MS = 10_000;

const HOSTNAME = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,62}$/;

export function isHostname(value: string): boolean {
  return HOSTNAME.test(value);
}

// ---------------------------------------------------------------------------
// Mapping. Apollo describes a company with an industry label and free keywords;
// Harbor's rules want three yes/no facts. The mapping says yes only on a clear
// signal and otherwise leaves the fact unknown, which blocks QUALIFIED and sends
// the lead to a person (FOLLOW_UP). It never turns a weak signal into a "no".
// ---------------------------------------------------------------------------

const SOFTWARE_INDUSTRIES = new Set([
  "computer software",
  "software development",
  "internet",
  "information technology & services",
  "information technology and services",
]);
const AGENCY_INDUSTRIES = new Set(["marketing & advertising", "marketing and advertising", "design", "graphic design"]);
const has = (words: readonly string[], ...needles: string[]) =>
  words.some((word) => needles.some((needle) => word === needle || word.includes(needle)));

export function mapApolloOrganization(org: Record<string, unknown>, domain: string): CompanyFacts {
  const industry = cleanText(org.industry).toLowerCase();
  const keywords = cleanList(org.keywords, 200, 80).map((k) => k.toLowerCase());
  const employeesRaw = org.estimated_num_employees;
  const employees =
    typeof employeesRaw === "number" && Number.isInteger(employeesRaw) && employeesRaw >= 0 ? employeesRaw : null;

  const saas = has(keywords, "saas", "software as a service");
  const sellsSoftware = SOFTWARE_INDUSTRIES.has(industry) || saas || has(keywords, "enterprise software", "b2b software")
    ? true
    : null;

  const b2b = has(keywords, "b2b", "saas", "enterprise software");
  const b2c = has(keywords, "b2c", "consumer", "d2c", "direct to consumer");
  const agency = AGENCY_INDUSTRIES.has(industry) || has(keywords, "agency");
  let businessModel: Company["businessModel"] = "UNKNOWN";
  if (agency && !b2b) businessModel = "AGENCY";
  else if (b2b && !b2c) businessModel = "B2B";
  else if (b2c && !b2b) businessModel = "B2C";

  const hasWebProduct = saas || has(keywords, "web application", "web app", "web platform", "cloud-based") ? true : null;

  const summary = cleanText(org.short_description, TEXT_LIMITS.summary);
  return {
    name: cleanText(org.name) || domain,
    employees,
    industry: cleanText(org.industry),
    businessModel,
    sellsSoftware,
    hasWebProduct,
    research: {
      domain,
      summary,
      recentNews: [],
      techSignals: cleanList(org.technology_names),
      hiringSignals: [],
    },
  };
}

function errorForStatus(status: number): LeadDataError {
  if (status === 401) return new LeadDataError("unauthorized", "enrichment", "Apollo rejected the API key (401).");
  if (status === 403) {
    return new LeadDataError("unauthorized", "enrichment", "Apollo denied access to organization enrichment (403); check the plan.");
  }
  if (status === 422) return new LeadDataError("invalid", "enrichment", "Apollo refused the domain (422).");
  if (status === 429) return new LeadDataError("rate_limited", "enrichment", "Apollo rate limit reached (429).");
  if (status >= 500) return new LeadDataError("unavailable", "enrichment", `Apollo is unavailable (${status}).`);
  return new LeadDataError("invalid", "enrichment", `Apollo answered ${status}.`);
}

export function createApolloEnrichment(config: ApolloConfig): CompanyEnrichmentSource {
  const apiKey = config.apiKey.trim();
  if (apiKey === "") throw new LeadDataError("not_configured", "enrichment", "APOLLO_API_KEY is not set.");
  const baseUrl = (config.baseUrl ?? APOLLO_DEFAULT_BASE_URL).replace(/\/+$/, "");
  const timeoutMs = config.timeoutMs ?? APOLLO_DEFAULT_TIMEOUT_MS;
  const doFetch: FetchLike = config.fetch ?? ((input, init) => globalThis.fetch(input, init));

  return {
    name: "apollo",
    async lookup(rawDomain) {
      const domain = rawDomain.trim().toLowerCase();
      // Never send something that is not a host name (a URL, an email, text from a message).
      if (!isHostname(domain)) return null;
      const url = `${baseUrl}/api/v1/organizations/enrich?domain=${encodeURIComponent(domain)}`;
      let response: Response;
      try {
        response = await doFetch(url, {
          method: "GET",
          headers: { "x-api-key": apiKey, accept: "application/json", "cache-control": "no-cache" },
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (error) {
        const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
        throw new LeadDataError(
          "unavailable",
          "enrichment",
          timedOut ? `Apollo did not answer within ${timeoutMs} ms.` : "Could not reach Apollo.",
        );
      }
      if (response.status === 404) return null;
      if (!response.ok) throw errorForStatus(response.status);
      let body: unknown;
      try {
        body = await response.json();
      } catch {
        throw new LeadDataError("unavailable", "enrichment", "Apollo sent a response that is not JSON.");
      }
      const org = (body as { organization?: unknown } | null)?.organization;
      if (typeof org !== "object" || org === null || Object.keys(org).length === 0) return null;
      return mapApolloOrganization(org as Record<string, unknown>, domain);
    },
  };
}
