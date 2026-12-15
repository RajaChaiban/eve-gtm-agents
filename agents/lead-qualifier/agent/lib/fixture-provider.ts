// Fixture implementation of LeadDataProvider. Reads ./fixtures.ts only.

import { COMPANIES, PEOPLE, RESEARCH } from "./fixtures.ts";
import type { LeadDataProvider } from "./providers.ts";
import { emailDomain } from "./rules.ts";

/** Read a fixture row by key. Object.hasOwn keeps "constructor" and "__proto__" from matching. */
function row<T>(table: Record<string, T>, key: string): T | null {
  return Object.hasOwn(table, key) ? table[key]! : null;
}

/** Reduce what a model may pass (a URL, host:port, an email address) to a bare domain. */
function normalizeDomain(domain: string): string {
  return domain
    .trim()
    .toLowerCase()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//, "") // scheme
    .replace(/[/?#].*$/, "") // path, query, fragment
    .replace(/^.*@/, "") // "user@" or "user:password@"
    .replace(/:\d+$/, "") // port
    .replace(/^www\./, "")
    .replace(/\.+$/, ""); // trailing dot
}

export const fixtureProvider: LeadDataProvider = {
  mode: "fixture",
  // The invented data has no CRM behind it: log_to_crm refuses, send_email writes the outbox only.
  crm: null,
  async enrichLead(email) {
    const key = email.trim().toLowerCase();
    const domain = emailDomain(key);
    return {
      person: row(PEOPLE, key),
      company: domain === null ? null : row(COMPANIES, domain),
    };
  },
  async researchCompany(domain) {
    return row(RESEARCH, normalizeDomain(domain));
  },
};
