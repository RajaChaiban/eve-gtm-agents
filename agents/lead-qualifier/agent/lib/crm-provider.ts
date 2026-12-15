// LeadDataProvider backed by a real CRM (through @gtm/crm) and, optionally, a
// company-enrichment API. Selected in providers.ts when CRM_PROVIDER names a CRM.
//
// What comes from where:
//   person (name, title), contact id, owner, do-not-contact  <- CRM contact by email
//   account, employees, industry                              <- CRM account (contact's, or by domain)
//   existing customer                                         <- the account has a won deal
//   B2B / sells software / web product, research notes        <- the enrichment API, if configured
// A fact no source gives stays unknown, and an unknown fact blocks QUALIFIED.

import { normalizeDomain, type CrmAccount, type CrmConnector, type CrmContact } from "@gtm/crm";
import type { CompanyEnrichmentSource, CompanyFacts } from "./apollo.ts";
import { asLeadDataError } from "./data-errors.ts";
import { cleanText, createTtlCache } from "./limits.ts";
import type { LeadDataProvider } from "./providers.ts";
import { emailDomain, isPersonalEmail } from "./rules.ts";
import type { Company, CrmMatch, Enrichment, Research } from "./types.ts";

/** Bounds on CRM reads for one lead. */
export const CRM_READ_LIMITS = {
  /** Accounts checked for a won deal when several share a domain. */
  maxAccountsChecked: 5,
  /** Deals read per account when looking for a won one (first page only). */
  dealsPerAccount: 100,
  /** How long one lead's lookup is reused by the later re-checks of the same session. */
  enrichmentCacheMs: 60_000,
  /** How long the owner list is reused. */
  ownerCacheMs: 10 * 60_000,
} as const;

export interface CrmProviderOptions {
  enrichment?: CompanyEnrichmentSource | null;
  now?: () => number;
}

/** Wrap a CRM call so every failure is a LeadDataError with source "crm". */
async function crmCall<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    throw asLeadDataError(error, "crm");
  }
}

export function contactName(contact: CrmContact): string {
  return cleanText(`${contact.firstName} ${contact.lastName}`);
}

/**
 * Join the CRM records and enrichment facts into the agent's Company. Pure.
 * `accounts` are every account matched; only a single match gives its own fields.
 */
export function buildCompany(
  domain: string,
  accounts: readonly CrmAccount[],
  customer: boolean,
  facts: CompanyFacts | null,
): Company | null {
  if (accounts.length === 0 && facts === null) return null;
  const account = accounts.length === 1 ? accounts[0]! : null;
  return {
    name: cleanText(account?.name) || facts?.name || domain,
    domain: account?.domain ?? domain,
    // The CRM's own number wins: a sales team curates it.
    employees: account?.employees ?? facts?.employees ?? null,
    industry: cleanText(account?.industry) || facts?.industry || "",
    businessModel: facts?.businessModel ?? "UNKNOWN",
    sellsSoftware: facts?.sellsSoftware ?? null,
    hasWebProduct: facts?.hasWebProduct ?? null,
    isHarborCustomer: customer,
  };
}

export function createCrmLeadProvider(crm: CrmConnector, options: CrmProviderOptions = {}): LeadDataProvider {
  const enrichment = options.enrichment ?? null;
  const now = options.now ?? Date.now;
  const leads = createTtlCache<Enrichment>(CRM_READ_LIMITS.enrichmentCacheMs, 200, now);
  const facts = createTtlCache<CompanyFacts | null>(10 * 60_000, 500, now);
  const owners = createTtlCache<Map<string, string>>(CRM_READ_LIMITS.ownerCacheMs, 1, now);

  const lookupFacts = (domain: string) => facts.get(domain, () => enrichment!.lookup(domain));

  async function isCustomer(accounts: readonly CrmAccount[]): Promise<boolean> {
    for (const account of accounts.slice(0, CRM_READ_LIMITS.maxAccountsChecked)) {
      const page = await crmCall(() =>
        crm.listDeals({ accountId: account.id, limit: CRM_READ_LIMITS.dealsPerAccount }),
      );
      if (page.items.some((deal) => deal.status === "won")) return true;
    }
    return false;
  }

  async function ownerName(ownerId: string | null, warnings: string[]): Promise<string | null> {
    if (ownerId === null) return null;
    try {
      const map = await owners.get("all", async () => {
        const users = await crm.listUsers();
        return new Map(users.map((user) => [user.id, cleanText(user.name)]));
      });
      return map.get(ownerId) || null;
    } catch {
      warnings.push("The CRM owner's name could not be loaded; only the owner id is shown.");
      return null;
    }
  }

  async function load(email: string): Promise<Enrichment> {
    const domain = emailDomain(email);
    const personal = isPersonalEmail(email);
    const warnings: string[] = [];
    if (domain === null) {
      return { person: null, company: null, crm: emptyMatch(), warnings };
    }

    const contact = await crmCall(() => crm.findContactByEmail(email));
    let accounts: CrmAccount[] = [];
    if (contact?.accountId) {
      const account = await crmCall(() => crm.getAccount(contact.accountId!));
      if (account) accounts = [account];
    }
    // A free-mail domain is shared by millions of people: never match an account on it.
    if (accounts.length === 0 && !personal) accounts = await crmCall(() => crm.findAccountsByDomain(domain));
    if (accounts.length > 1) {
      warnings.push(
        `${accounts.length} CRM accounts use the domain ${domain}; the agent did not pick one. A person should check which is right.`,
      );
    }
    const customer = await isCustomer(accounts);

    let companyFacts: CompanyFacts | null = null;
    if (enrichment && !personal) {
      try {
        companyFacts = await lookupFacts(domain);
      } catch (error) {
        const e = asLeadDataError(error, "enrichment");
        // Partial data: carry on with the CRM facts. Unknown facts block QUALIFIED.
        warnings.push(`Company enrichment failed (${e.code}): ${e.message} B2B, software and web-product facts are unknown.`);
      }
    }
    if (!enrichment && !personal) {
      warnings.push("No company-enrichment source is configured, so B2B, software and web-product facts are unknown.");
    }

    const account = accounts.length === 1 ? accounts[0]! : null;
    const ownerId = contact?.ownerId ?? account?.ownerId ?? null;
    return {
      person: contact ? { name: contactName(contact), title: cleanText(contact.title) } : null,
      company: buildCompany(domain, accounts, customer, companyFacts),
      crm: {
        contactId: contact?.id ?? null,
        accountId: account?.id ?? null,
        ownerId,
        ownerName: await ownerName(ownerId, warnings),
        doNotContact: contact?.doNotContact ?? false,
      },
      warnings,
    };
  }

  return {
    mode: "crm",
    crm,
    enrichLead(email) {
      const key = email.trim().toLowerCase();
      return leads.get(key, () => load(key));
    },
    async researchCompany(domain): Promise<Research | null> {
      if (!enrichment) return null;
      const bare = normalizeDomain(domain);
      if (bare === null) return null;
      const result = await lookupFacts(bare).catch((error: unknown) => {
        throw asLeadDataError(error, "enrichment");
      });
      if (!result) return null;
      const { research } = result;
      const empty = research.summary === "" && research.techSignals.length === 0;
      return empty ? null : research;
    },
  };
}

export function emptyMatch(): CrmMatch {
  return { contactId: null, accountId: null, ownerId: null, ownerName: null, doNotContact: false };
}
