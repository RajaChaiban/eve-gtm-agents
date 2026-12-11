// Salesforce connector: REST API with an OAuth access token.
//
// Endpoints (checked against developer.salesforce.com, December 2026):
//   GET   /services/data/vXX.X/query?q=SOQL      first page (up to 2000 records)
//   GET   <nextRecordsUrl>                       further pages, until done = true
//   POST  /services/data/vXX.X/sobjects/Note     {ParentId, Title, Body}
//   PATCH /services/data/vXX.X/sobjects/{Object}/{id}   204 No Content
//   POST  /services/oauth2/token                 client-credentials flow (optional)
//
// Salesforce's REST API has no merge resource (merge() is a SOAP API call), so
// mergeRecords throws "unsupported" and capabilities.merge is empty.
// There is no standard Opportunity loss-reason field: set
// SALESFORCE_LOSS_REASON_FIELD to your org's field (for example Loss_Reason__c).

import { CrmError, type CrmErrorCode } from "../errors.ts";
import {
  checkFieldUpdate,
  normalizeDomain,
  requireText,
  str,
  strOrNull,
  toIsoDate,
  toIsoTimestamp,
  toNumberOrNull,
} from "../fields.ts";
import { createHttpClient, type FetchLike } from "../http.ts";
import type {
  ActivityKind,
  Capabilities,
  CrmAccount,
  CrmActivity,
  CrmConnector,
  CrmContact,
  CrmDeal,
  CrmUser,
  Page,
  RecordKind,
} from "../types.ts";

const PROVIDER = "salesforce";
export const DEFAULT_API_VERSION = "v66.0";

export interface SalesforceConfig {
  /** https://yourdomain.my.salesforce.com */
  instanceUrl: string;
  /** A ready access token (for example from `sf org display`). */
  accessToken?: string;
  /** Client-credentials flow: used to get a token when none is given, and to refresh one after a 401. */
  clientId?: string;
  clientSecret?: string;
  /** "v66.0" by default. */
  apiVersion?: string;
  /** Opportunity field holding the loss reason, for example Loss_Reason__c. Unset: lossReason is null and not writable. */
  lossReasonField?: string;
  fetch?: FetchLike;
  timeoutMs?: number;
  maxRetries?: number;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
}

const SOBJECT: Record<RecordKind, string> = { contact: "Contact", account: "Account", deal: "Opportunity" };

const CONTACT_FIELDS = [
  "Id",
  "FirstName",
  "LastName",
  "Email",
  "Title",
  "Phone",
  "AccountId",
  "OwnerId",
  "HasOptedOutOfEmail",
  "DoNotCall",
  "CreatedDate",
  "LastActivityDate",
];
const ACCOUNT_FIELDS = ["Id", "Name", "Website", "Industry", "NumberOfEmployees", "OwnerId", "CreatedDate", "LastActivityDate"];
const OPPORTUNITY_FIELDS = [
  "Id",
  "Name",
  "AccountId",
  "OwnerId",
  "StageName",
  "Amount",
  "CloseDate",
  "CreatedDate",
  "LastActivityDate",
  "IsClosed",
  "IsWon",
];

const WRITE_FIELD: Record<RecordKind, Record<string, string>> = {
  contact: { firstName: "FirstName", lastName: "LastName", email: "Email", title: "Title", phone: "Phone", ownerId: "OwnerId" },
  account: { name: "Name", domain: "Website", industry: "Industry", ownerId: "OwnerId" },
  deal: { name: "Name", stage: "StageName", amount: "Amount", closeDate: "CloseDate", ownerId: "OwnerId" },
};

type SfRecord = Record<string, unknown> & { Id: string };
interface SfQueryResult {
  totalSize: number;
  done: boolean;
  nextRecordsUrl?: string;
  records: SfRecord[];
}

// --- SOQL helpers -------------------------------------------------------------

/** A SOQL string literal. Escapes backslash and quote (SOQL reserved characters). */
export function soqlString(value: string): string {
  return `'${value.replace(/\\/g, "\\\\").replace(/'/g, "\\'").replace(/\n/g, "\\n").replace(/\r/g, "\\r")}'`;
}

/** A SOQL LIKE pattern body: also escapes the % and _ wildcards. */
export function soqlLikeBody(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/'/g, "\\'").replace(/%/g, "\\%").replace(/_/g, "\\_");
}

export const isSalesforceId = (id: string) => /^[a-zA-Z0-9]{15}(?:[a-zA-Z0-9]{3})?$/.test(id);

// --- Mapping --------------------------------------------------------------------

export function mapContact(r: SfRecord): CrmContact {
  return {
    id: r.Id,
    firstName: str(r.FirstName),
    lastName: str(r.LastName),
    email: str(r.Email),
    title: str(r.Title),
    phone: str(r.Phone),
    accountId: strOrNull(r.AccountId),
    ownerId: strOrNull(r.OwnerId),
    leadStatus: null,
    doNotContact: r.HasOptedOutOfEmail === true || r.DoNotCall === true,
    createdAt: toIsoTimestamp(r.CreatedDate),
    lastActivityAt: toIsoTimestamp(r.LastActivityDate),
  };
}

export function mapAccount(r: SfRecord): CrmAccount {
  return {
    id: r.Id,
    name: str(r.Name),
    domain: normalizeDomain(r.Website as string | null),
    industry: str(r.Industry),
    employees: toNumberOrNull(r.NumberOfEmployees),
    ownerId: strOrNull(r.OwnerId),
    createdAt: toIsoTimestamp(r.CreatedDate),
    lastActivityAt: toIsoTimestamp(r.LastActivityDate),
  };
}

export function mapOpportunity(r: SfRecord, lossReasonField: string | undefined): CrmDeal {
  return {
    id: r.Id,
    name: str(r.Name),
    accountId: strOrNull(r.AccountId),
    ownerId: strOrNull(r.OwnerId),
    stage: str(r.StageName),
    status: r.IsWon === true ? "won" : r.IsClosed === true ? "lost" : "open",
    amount: toNumberOrNull(r.Amount),
    closeDate: toIsoDate(r.CloseDate),
    createdAt: toIsoTimestamp(r.CreatedDate),
    lastActivityAt: toIsoTimestamp(r.LastActivityDate),
    lossReason: lossReasonField ? strOrNull(r[lossReasonField]) : null,
  };
}

export function mapTask(r: SfRecord): CrmActivity {
  const subtype = str(r.TaskSubtype);
  const kind: ActivityKind = subtype === "Email" ? "email" : subtype === "Call" ? "call" : "task";
  const callType = str(r.CallType);
  return {
    id: r.Id,
    kind,
    direction: callType === "Inbound" ? "inbound" : callType === "Outbound" ? "outbound" : null,
    occurredAt: toIsoTimestamp(r.ActivityDate ?? r.CreatedDate),
    subject: strOrNull(r.Subject),
    body: str(r.Description),
    ownerId: strOrNull(r.OwnerId),
  };
}

// --- Errors -----------------------------------------------------------------------

function describeError(status: number, body: unknown): { code?: CrmErrorCode; message?: string; retryable?: boolean } {
  const first = (Array.isArray(body) ? body[0] : body) as { message?: string; errorCode?: string; error?: string } | undefined;
  const errorCode = first?.errorCode ?? first?.error ?? "";
  const tag = errorCode ? ` ${errorCode}` : "";
  const detail = typeof first?.message === "string" ? ` ${first.message.slice(0, 300)}` : "";
  if (errorCode === "REQUEST_LIMIT_EXCEEDED") {
    // The org's rolling 24-hour API limit: waiting seconds will not help.
    return { code: "rate_limited", message: `Salesforce API request limit exceeded (${status}).${detail}`, retryable: false };
  }
  if (status === 401 || errorCode === "invalid_client" || errorCode === "invalid_grant") {
    return { code: "unauthorized", message: `Salesforce rejected the credentials (${status}${tag}).` };
  }
  if (status === 403) return { code: "unauthorized", message: `Salesforce refused the request (403${tag}).${detail}` };
  if (status === 404) return { code: "not_found", message: `Salesforce found no such record (404${tag}).${detail}` };
  if (status === 429) return { code: "rate_limited", message: "Salesforce rate limit reached (429)." };
  if (status >= 500) return { code: "unavailable", message: `Salesforce is unavailable (${status}).` };
  return { code: "invalid", message: `Salesforce rejected the request (${status}${tag}).${detail}` };
}

// --- Connector ------------------------------------------------------------------------

export function createSalesforceConnector(config: SalesforceConfig): CrmConnector {
  const instanceUrl = (config.instanceUrl ?? "").replace(/\/+$/, "");
  if (!/^https:\/\//.test(instanceUrl)) {
    throw new CrmError("not_configured", "SALESFORCE_INSTANCE_URL must be an https:// URL.", { provider: PROVIDER });
  }
  const canRefresh = Boolean(config.clientId && config.clientSecret);
  if (!config.accessToken && !canRefresh) {
    throw new CrmError(
      "not_configured",
      "Set SALESFORCE_ACCESS_TOKEN, or SALESFORCE_CLIENT_ID and SALESFORCE_CLIENT_SECRET.",
      { provider: PROVIDER },
    );
  }
  const apiVersion = /^v\d+\.\d$/.test(config.apiVersion ?? "") ? (config.apiVersion as string) : DEFAULT_API_VERSION;
  const dataPath = `/services/data/${apiVersion}`;
  const lossReasonField = config.lossReasonField?.trim() || undefined;
  if (lossReasonField && !/^[A-Za-z][A-Za-z0-9_]*$/.test(lossReasonField)) {
    throw new CrmError("not_configured", "SALESFORCE_LOSS_REASON_FIELD is not a valid field name.", { provider: PROVIDER });
  }
  const opportunityFields = lossReasonField ? [...OPPORTUNITY_FIELDS, lossReasonField] : OPPORTUNITY_FIELDS;
  const writeField: Record<RecordKind, Record<string, string>> = {
    ...WRITE_FIELD,
    deal: lossReasonField ? { ...WRITE_FIELD.deal, lossReason: lossReasonField } : WRITE_FIELD.deal,
  };
  const capabilities: Capabilities = {
    merge: [],
    unwritableFields: { contact: ["leadStatus"], deal: lossReasonField ? [] : ["lossReason"] },
  };

  let token = config.accessToken ?? "";
  const common = {
    provider: PROVIDER,
    baseUrl: instanceUrl,
    secrets: () => [token, config.clientSecret ?? ""],
    fetch: config.fetch,
    timeoutMs: config.timeoutMs,
    maxRetries: config.maxRetries,
    sleep: config.sleep,
    random: config.random,
    describeError,
  };
  const authHttp = createHttpClient({ ...common, authorization: async () => "" });

  async function fetchToken(): Promise<void> {
    const res = await authHttp.request<{ access_token?: string }>("POST", "/services/oauth2/token", {
      noAuth: true,
      form: { grant_type: "client_credentials", client_id: config.clientId ?? "", client_secret: config.clientSecret ?? "" },
    });
    if (!res?.access_token) throw new CrmError("unauthorized", "Salesforce returned no access token.", { provider: PROVIDER });
    token = res.access_token;
  }

  const http = createHttpClient({
    ...common,
    authorization: async () => {
      if (token === "") await fetchToken();
      return `Bearer ${token}`;
    },
    onUnauthorized: canRefresh
      ? async () => {
          await fetchToken();
          return true;
        }
      : undefined,
  });

  async function query(soql: string): Promise<SfQueryResult> {
    return http.request<SfQueryResult>("GET", `${dataPath}/query`, { query: { q: soql } });
  }

  async function queryPage<T>(soql: string, cursor: string | undefined, map: (r: SfRecord) => T): Promise<Page<T>> {
    let res: SfQueryResult;
    if (cursor !== undefined) {
      // Only ever follow a nextRecordsUrl on this instance's query resource.
      if (!/^\/services\/data\/v\d+\.\d\/query\/[A-Za-z0-9-]+$/.test(cursor)) {
        throw new CrmError("invalid", "Unknown cursor.", { provider: PROVIDER });
      }
      res = await http.request<SfQueryResult>("GET", cursor);
    } else {
      res = await query(soql);
    }
    return { items: res.records.map(map), nextCursor: res.done ? null : (res.nextRecordsUrl ?? null) };
  }

  async function queryAll(soql: string): Promise<SfRecord[]> {
    const out: SfRecord[] = [];
    let cursor: string | undefined;
    do {
      const page = await queryPage(soql, cursor, (r) => r);
      out.push(...page.items);
      cursor = page.nextCursor ?? undefined;
    } while (cursor !== undefined && out.length < 50_000);
    return out;
  }

  async function getById<T>(object: string, fields: readonly string[], id: string, map: (r: SfRecord) => T): Promise<T | null> {
    if (!isSalesforceId(id)) return null;
    const res = await query(`SELECT ${fields.join(", ")} FROM ${object} WHERE Id = ${soqlString(id)} LIMIT 1`);
    const row = res.records[0];
    return row === undefined ? null : map(row);
  }

  const requireId = (kind: string, id: string) => {
    if (!isSalesforceId(id)) throw new CrmError("invalid", `"${id}" is not a Salesforce ${kind} id.`, { provider: PROVIDER });
  };

  return {
    provider: PROVIDER,
    capabilities,

    async listUsers(): Promise<CrmUser[]> {
      const rows = await queryAll("SELECT Id, Name, Email, IsActive FROM User ORDER BY Id");
      return rows.map((r) => ({ id: r.Id, name: str(r.Name), email: strOrNull(r.Email), active: r.IsActive === true }));
    },
    listContacts(options = {}) {
      return queryPage(`SELECT ${CONTACT_FIELDS.join(", ")} FROM Contact ORDER BY Id`, options.cursor, mapContact);
    },
    listAccounts(options = {}) {
      return queryPage(`SELECT ${ACCOUNT_FIELDS.join(", ")} FROM Account ORDER BY Id`, options.cursor, mapAccount);
    },
    listDeals(options = {}) {
      if (options.accountId !== undefined && !isSalesforceId(options.accountId)) {
        return Promise.resolve({ items: [], nextCursor: null });
      }
      const where = options.accountId !== undefined ? ` WHERE AccountId = ${soqlString(options.accountId)}` : "";
      return queryPage(
        `SELECT ${opportunityFields.join(", ")} FROM Opportunity${where} ORDER BY Id`,
        options.cursor,
        (r) => mapOpportunity(r, lossReasonField),
      );
    },
    getContact(id) {
      return getById("Contact", CONTACT_FIELDS, id, mapContact);
    },
    getAccount(id) {
      return getById("Account", ACCOUNT_FIELDS, id, mapAccount);
    },
    getDeal(id) {
      return getById("Opportunity", opportunityFields, id, (r) => mapOpportunity(r, lossReasonField));
    },
    async findContactByEmail(email) {
      const wanted = email.trim();
      if (!/^[^\s@]+@[^\s@]+$/.test(wanted)) return null;
      const res = await query(`SELECT ${CONTACT_FIELDS.join(", ")} FROM Contact WHERE Email = ${soqlString(wanted)} LIMIT 1`);
      const row = res.records[0];
      return row === undefined ? null : mapContact(row);
    },
    async findAccountsByDomain(domain) {
      const wanted = normalizeDomain(domain);
      if (wanted === null) return [];
      const res = await query(
        `SELECT ${ACCOUNT_FIELDS.join(", ")} FROM Account WHERE Website LIKE '%${soqlLikeBody(wanted)}%' LIMIT 200`,
      );
      return res.records.map(mapAccount).filter((a) => a.domain === wanted);
    },
    async listActivities(target, options = {}) {
      if (!isSalesforceId(target.id)) return [];
      const kinds = options.kinds ?? ["email", "call", "note", "meeting", "task"];
      const limit = Math.max(1, Math.min(200, options.limit ?? 50));
      const id = soqlString(target.id);
      const link = target.kind === "contact" ? "WhoId" : "WhatId";
      const out: CrmActivity[] = [];
      if (kinds.some((k) => k === "email" || k === "call" || k === "task")) {
        const res = await query(
          `SELECT Id, Subject, Description, TaskSubtype, CallType, ActivityDate, CreatedDate, OwnerId FROM Task WHERE ${link} = ${id} ORDER BY CreatedDate DESC LIMIT ${limit}`,
        );
        out.push(...res.records.map(mapTask).filter((a) => kinds.includes(a.kind)));
      }
      if (kinds.includes("meeting")) {
        const res = await query(
          `SELECT Id, Subject, Description, StartDateTime, OwnerId FROM Event WHERE ${link} = ${id} ORDER BY StartDateTime DESC LIMIT ${limit}`,
        );
        for (const r of res.records) {
          out.push({
            id: r.Id,
            kind: "meeting",
            direction: null,
            occurredAt: toIsoTimestamp(r.StartDateTime),
            subject: strOrNull(r.Subject),
            body: str(r.Description),
            ownerId: strOrNull(r.OwnerId),
          });
        }
      }
      if (kinds.includes("note")) {
        const res = await query(
          `SELECT Id, Title, Body, CreatedDate, OwnerId FROM Note WHERE ParentId = ${id} ORDER BY CreatedDate DESC LIMIT ${limit}`,
        );
        for (const r of res.records) {
          out.push({
            id: r.Id,
            kind: "note",
            direction: null,
            occurredAt: toIsoTimestamp(r.CreatedDate),
            subject: strOrNull(r.Title),
            body: str(r.Body),
            ownerId: strOrNull(r.OwnerId),
          });
        }
      }
      out.sort((a, b) => (b.occurredAt ?? "").localeCompare(a.occurredAt ?? ""));
      return out.slice(0, limit);
    },

    async createNote(input) {
      const body = requireText(PROVIDER, "body", input.body, 32_000);
      requireId(input.target.kind, input.target.id);
      const title = (input.title?.trim() || body.split("\n")[0]?.trim() || "Note").slice(0, 80);
      const res = await http.request<{ id: string; success: boolean }>("POST", `${dataPath}/sobjects/Note`, {
        body: { ParentId: input.target.id, Title: title, Body: body },
      });
      return { id: res.id };
    },
    async updateRecordFields(update) {
      checkFieldUpdate(PROVIDER, update, capabilities);
      requireId(update.kind, update.id);
      const fields: Record<string, string | number> = {};
      for (const [field, value] of Object.entries(update.fields)) {
        if (value === undefined) continue;
        const name = writeField[update.kind][field];
        if (name === undefined) throw new CrmError("unsupported", `No Salesforce field for ${field}.`, { provider: PROVIDER });
        fields[name] = field === "domain" ? (normalizeDomain(String(value)) ?? "") : (value as string | number);
      }
      await http.request("PATCH", `${dataPath}/sobjects/${SOBJECT[update.kind]}/${update.id}`, { body: fields });
    },
    async mergeRecords() {
      throw new CrmError(
        "unsupported",
        "Salesforce's REST API has no merge resource (merge is a SOAP API call). Merge in Salesforce, or add a SOAP or Apex endpoint.",
        { provider: PROVIDER },
      );
    },
    async setDoNotContact(contactId) {
      requireId("contact", contactId);
      await http.request("PATCH", `${dataPath}/sobjects/Contact/${contactId}`, {
        body: { HasOptedOutOfEmail: true, DoNotCall: true },
      });
    },
  };
}
