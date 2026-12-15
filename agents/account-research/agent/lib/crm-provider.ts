// A ResearchProvider that reads a connected CRM through @gtm/crm's CrmConnector.
// Selected in providers.ts when CRM_PROVIDER names a real CRM.
//
// A CRM has no firmographics, news, tech-stack or open-role research: it holds
// the account record, its deals and its activity timeline. So a CRM dossier has
// crm_deal and crm_activity sources only, the company facts that a CRM does not
// hold (business model, web product) are null, and the fit rules therefore never
// allow STRONG. Activity text is outside text: contact details are removed and it
// is cut to one line before the model sees it (sanitize.ts).
//
// Plain TypeScript: no eve imports. Tested in tests/crm-provider.test.ts.

import { collectAll, normalizeDomain as crmDomain, type CrmAccount, type CrmActivity, type CrmConnector, type CrmDeal } from "@gtm/crm";
import { ResearchError } from "./errors.ts";
import type { ResearchProvider } from "./providers.ts";
import { normalizeDomain, resolveAccount } from "./rules.ts";
import { cleanSourceText, dedupeIds, plainLine, stableSourceId } from "./sanitize.ts";
import type { Account, AccountMatch, Dossier, Source } from "./types.ts";

export const CRM_READ_LIMITS = {
  /** Accounts read to match a typed name. A larger CRM is matched by domain only. */
  accounts: 2000,
  /** Deals per dossier (first page). */
  deals: 20,
  /** Newest activities per dossier. */
  activities: 20,
  /** Characters of one activity's text shown to the model. */
  activityChars: 600,
  /** Characters of a source title. */
  titleChars: 120,
} as const;

export interface CrmResearchOptions {
  now?: () => Date;
}

/** A CRM account as this agent's Account. The CRM has no business-model or web-product field. */
export function toAccount(record: CrmAccount, isHarborCustomer: boolean): Account | null {
  const domain = crmDomain(record.domain);
  if (domain === null) return null;
  return {
    name: plainLine(record.name, CRM_READ_LIMITS.titleChars),
    domain,
    aliases: [],
    employees: record.employees,
    industry: plainLine(record.industry, CRM_READ_LIMITS.titleChars),
    businessModel: "UNKNOWN",
    sellsSoftware: null,
    hasWebProduct: null,
    isHarborCustomer,
    crmId: record.id,
  };
}

function day(value: string | null): string | null {
  if (value === null) return null;
  const match = /^\d{4}-\d{2}-\d{2}/.exec(value);
  return match ? match[0] : null;
}

export function dealSource(deal: CrmDeal): Source {
  const facts = [`Stage: ${deal.stage}.`, `Status: ${deal.status}.`];
  if (deal.amount !== null) facts.push(`Amount: ${deal.amount}.`);
  if (deal.closeDate !== null) facts.push(`Close date: ${day(deal.closeDate) ?? deal.closeDate}.`);
  if (deal.lossReason !== null && deal.lossReason.trim() !== "") facts.push(`Loss reason: ${deal.lossReason}.`);
  return {
    id: stableSourceId("CRM-D", deal.id),
    kind: "crm_deal",
    title: plainLine(`Deal: ${deal.name}`, CRM_READ_LIMITS.titleChars),
    text: cleanSourceText(facts.join(" "), CRM_READ_LIMITS.activityChars),
    // An open deal is as current as its last activity; a closed one dates from its close.
    date: day(deal.status === "open" ? (deal.lastActivityAt ?? deal.createdAt) : (deal.closeDate ?? deal.lastActivityAt)),
    url: `crm://deal/${encodeURIComponent(deal.id)}`,
  };
}

export function activitySource(activity: CrmActivity): Source {
  const subject = activity.subject === null ? "" : `: ${activity.subject}`;
  return {
    id: stableSourceId("CRM-A", activity.id),
    kind: "crm_activity",
    title: cleanSourceText(`${activity.kind}${subject}`, CRM_READ_LIMITS.titleChars),
    text: cleanSourceText(activity.body, CRM_READ_LIMITS.activityChars),
    date: day(activity.occurredAt),
    url: `crm://activity/${encodeURIComponent(activity.id)}`,
  };
}

export function createCrmResearchProvider(connector: CrmConnector, options: CrmResearchOptions = {}): ResearchProvider {
  const now = options.now ?? (() => new Date());

  async function accountsByDomain(domain: string): Promise<CrmAccount[]> {
    return connector.findAccountsByDomain(domain);
  }

  return {
    mode: "crm",
    crm: connector,

    async findAccount(query): Promise<AccountMatch> {
      const tokens = query.trim().split(/\s+/).filter((token) => token !== "");
      // A typed domain is looked up directly, so a large CRM still resolves it.
      if (tokens.length === 1) {
        const domain = normalizeDomain(tokens[0]!);
        if (domain.includes(".")) {
          const records = (await accountsByDomain(domain)).flatMap((record) => toAccount(record, false) ?? []);
          if (records.length === 1) return { status: "found", account: records[0]! };
          if (records.length > 1) {
            return { status: "ambiguous", candidates: records, reason: "Several CRM accounts share this domain." };
          }
          return { status: "not_found" };
        }
      }
      const all = await collectAll(
        (cursor) => connector.listAccounts({ ...(cursor === undefined ? {} : { cursor }), limit: 100 }),
        CRM_READ_LIMITS.accounts,
      );
      const accounts = all.flatMap((record) => toAccount(record, false) ?? []);
      const match = resolveAccount(query, accounts);
      if (match.status === "not_found" && all.length >= CRM_READ_LIMITS.accounts) {
        return {
          status: "not_found",
          reason: `Only the first ${CRM_READ_LIMITS.accounts} CRM accounts were searched by name. Ask the rep for the domain.`,
        };
      }
      return match;
    },

    async getDossier(domain): Promise<Dossier | null> {
      const wanted = normalizeDomain(domain);
      const records = await accountsByDomain(wanted);
      if (records.length === 0) return null;
      if (records.length > 1) {
        throw new ResearchError(
          "duplicate_accounts",
          `${records.length} CRM accounts share the domain ${wanted}. Merge them in the CRM before researching it.`,
        );
      }
      const record = records[0]!;
      const [deals, activities] = await Promise.all([
        connector.listDeals({ accountId: record.id, limit: CRM_READ_LIMITS.deals }),
        connector.listActivities({ kind: "account", id: record.id }, { limit: CRM_READ_LIMITS.activities }),
      ]);
      const account = toAccount(record, deals.items.some((deal) => deal.status === "won"));
      if (account === null) {
        throw new ResearchError("no_crm_record", `The CRM account for ${wanted} has no usable domain.`);
      }
      const gaps: string[] = [];
      if (deals.nextCursor !== null) {
        gaps.push(`Only the first ${CRM_READ_LIMITS.deals} CRM deals were read; customer status may be incomplete.`);
      }
      if (activities.length >= CRM_READ_LIMITS.activities) {
        gaps.push(`Only the newest ${CRM_READ_LIMITS.activities} CRM activities were read.`);
      }
      return {
        account,
        sources: dedupeIds([...deals.items.map(dealSource), ...activities.map(activitySource)]),
        retrievedAt: now().toISOString().slice(0, 10),
        ...(gaps.length === 0 ? {} : { gaps }),
      };
    },
  };
}
