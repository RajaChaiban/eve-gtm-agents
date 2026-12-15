// TEMPLATE: copy this file to add a CRM. It compiles as is; nothing imports it.
//
// 1. Copy to src/connectors/<yourcrm>.ts and rename "acme" / "ACME_*".
// 2. Fill in each method. Use the shared HTTP client (timeouts, 429 retry with
//    backoff, CrmError mapping, secret scrubbing) and the shared helpers in
//    fields.ts (checkFieldUpdate is mandatory before any update).
// 3. Register it: in src/registry.ts, import `acmeDefinition` and add it to CONNECTORS.
// 4. Add tests with a mocked fetch, like tests/hubspot.test.ts.
//
// Rules every connector keeps:
// - get*/find* return null (or []) for "not found"; everything else throws CrmError.
// - Writes are only the four narrow methods. Never add a generic "request" method.
// - Never put a credential in a return value or an error message.

import { CrmError } from "../errors.ts";
import { checkFieldUpdate, clampLimit, normalizeDomain, str, strOrNull } from "../fields.ts";
import { createHttpClient, type FetchLike } from "../http.ts";
import { httpTuning, type ConnectorDefinition } from "../registry.ts";
import type { Capabilities, CrmAccount, CrmConnector, CrmContact, Page } from "../types.ts";

const PROVIDER = "acme";

interface AcmePerson {
  id: string;
  first_name?: string;
  last_name?: string;
  email?: string;
  owner_id?: string;
}

function mapPerson(p: AcmePerson): CrmContact {
  return {
    id: p.id,
    firstName: str(p.first_name),
    lastName: str(p.last_name),
    email: str(p.email),
    title: "",
    phone: "",
    accountId: null,
    ownerId: strOrNull(p.owner_id),
    leadStatus: null,
    doNotContact: false,
    createdAt: null,
    lastActivityAt: null,
  };
}

export function createAcmeConnector(config: { apiKey: string; fetch?: FetchLike; timeoutMs?: number; maxRetries?: number }): CrmConnector {
  const http = createHttpClient({
    provider: PROVIDER,
    baseUrl: "https://api.acme-crm.example",
    authorization: async () => `Bearer ${config.apiKey}`,
    secrets: () => [config.apiKey],
    fetch: config.fetch,
    timeoutMs: config.timeoutMs,
    maxRetries: config.maxRetries,
  });
  const capabilities: Capabilities = { merge: [], unwritableFields: {} };
  const todo = (what: string) => new CrmError("unsupported", `${what} is not implemented for ${PROVIDER} yet.`, { provider: PROVIDER });

  return {
    provider: PROVIDER,
    capabilities,
    async listUsers() {
      throw todo("listUsers");
    },
    async listContacts(options = {}): Promise<Page<CrmContact>> {
      const res = await http.request<{ data: AcmePerson[]; next?: string }>("GET", "/v1/persons", {
        query: { limit: clampLimit(options.limit, 100, 500), cursor: options.cursor },
      });
      return { items: res.data.map(mapPerson), nextCursor: res.next ?? null };
    },
    async listAccounts(): Promise<Page<CrmAccount>> {
      throw todo("listAccounts");
    },
    async listDeals() {
      throw todo("listDeals");
    },
    async getContact(id) {
      const res = await http.request<AcmePerson | null>("GET", `/v1/persons/${encodeURIComponent(id)}`, { nullOn404: true });
      return res === null ? null : mapPerson(res);
    },
    async getAccount() {
      throw todo("getAccount");
    },
    async getDeal() {
      throw todo("getDeal");
    },
    async findContactByEmail() {
      throw todo("findContactByEmail");
    },
    async findAccountsByDomain(domain) {
      if (normalizeDomain(domain) === null) return [];
      throw todo("findAccountsByDomain");
    },
    async listActivities() {
      throw todo("listActivities");
    },
    async createNote() {
      throw todo("createNote");
    },
    async updateRecordFields(update) {
      checkFieldUpdate(PROVIDER, update, capabilities);
      throw todo("updateRecordFields");
    },
    async mergeRecords() {
      throw todo("mergeRecords");
    },
    async setDoNotContact() {
      throw todo("setDoNotContact");
    },
  };
}

export const acmeDefinition: ConnectorDefinition = {
  name: PROVIDER,
  missingEnv: (env) => ((env.ACME_API_KEY ?? "").trim() === "" ? ["ACME_API_KEY"] : []),
  create: (env, deps) => createAcmeConnector({ apiKey: (env.ACME_API_KEY ?? "").trim(), ...httpTuning(env), fetch: deps.fetch }),
};
