// HubSpot connector: CRM v3 REST with a private-app access token.
//
// Endpoints (checked against developers.hubspot.com, December 2026):
//   GET   /crm/v3/objects/{type}?limit&after&properties&associations   list (max 100 per page)
//   GET   /crm/v3/objects/{type}/{id}?properties&associations          read one
//   GET   /crm/v3/objects/contacts/{email}?idProperty=email            contact by email
//   POST  /crm/v3/objects/{type}/search                                search (max 200 per page)
//   POST  /crm/v3/objects/{type}/batch/read                            read many by id (100 per call)
//   PATCH /crm/v3/objects/{type}/{id}                                  update properties
//   POST  /crm/v3/objects/{contacts|companies}/merge                   {primaryObjectId, objectIdToMerge}
//   POST  /crm/v3/objects/notes                                        note with associations (202/190/214)
//   GET   /crm/v3/owners?archived=                                     users who can own records
//   POST  /communication-preferences/v4/statuses/{email}/unsubscribe-all?channel=EMAIL
//
// HubSpot has announced that the numbered (v1-v4) paths become unsupported in
// September 2027 in favour of date-versioned paths (/crm/objects/2026-03/...).
// Every path is built in one place below (objectsPath and friends) to keep
// that migration small. See packages/crm/README.md.

import { CrmError, type CrmErrorCode } from "../errors.ts";
import {
  checkFieldUpdate,
  clampLimit,
  normalizeDomain,
  requireText,
  str,
  strOrNull,
  toIsoDate,
  toIsoTimestamp,
  toNumberOrNull,
} from "../fields.ts";
import { createHttpClient, type FetchLike, type HttpClient } from "../http.ts";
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

const PROVIDER = "hubspot";

export interface HubSpotConfig {
  accessToken: string;
  /** Default https://api.hubapi.com */
  baseUrl?: string;
  /** Deal property that holds the loss reason. Default closed_lost_reason. */
  lossReasonProperty?: string;
  fetch?: FetchLike;
  timeoutMs?: number;
  maxRetries?: number;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
}

// --- Paths -----------------------------------------------------------------

const OBJECT_TYPE: Record<RecordKind, string> = { contact: "contacts", account: "companies", deal: "deals" };
const objectsPath = (type: string) => `/crm/v3/objects/${type}`;
const OWNERS_PATH = "/crm/v3/owners";
const unsubscribeAllPath = (email: string) =>
  `/communication-preferences/v4/statuses/${encodeURIComponent(email)}/unsubscribe-all`;

/** HUBSPOT_DEFINED association type ids, note -> record. */
export const NOTE_ASSOCIATION_TYPE: Record<RecordKind, number> = { contact: 202, account: 190, deal: 214 };

// --- Properties requested and their normalized names ------------------------

export const CONTACT_PROPERTIES = [
  "firstname",
  "lastname",
  "email",
  "jobtitle",
  "phone",
  "hubspot_owner_id",
  "hs_lead_status",
  "hs_email_optout",
  "createdate",
  "notes_last_updated",
] as const;
export const COMPANY_PROPERTIES = [
  "name",
  "domain",
  "industry",
  "numberofemployees",
  "hubspot_owner_id",
  "createdate",
  "notes_last_updated",
] as const;
const BASE_DEAL_PROPERTIES = [
  "dealname",
  "amount",
  "dealstage",
  "pipeline",
  "closedate",
  "hubspot_owner_id",
  "createdate",
  "notes_last_updated",
  "hs_is_closed",
  "hs_is_closed_won",
] as const;

const WRITE_PROPERTY: Record<RecordKind, Record<string, string>> = {
  contact: {
    firstName: "firstname",
    lastName: "lastname",
    email: "email",
    title: "jobtitle",
    phone: "phone",
    ownerId: "hubspot_owner_id",
    leadStatus: "hs_lead_status",
  },
  account: { name: "name", domain: "domain", industry: "industry", ownerId: "hubspot_owner_id" },
  deal: {
    name: "dealname",
    stage: "dealstage",
    amount: "amount",
    closeDate: "closedate",
    ownerId: "hubspot_owner_id",
    lossReason: "closed_lost_reason",
  },
};

const ACTIVITY_OBJECT: Record<Exclude<ActivityKind, "task">, { type: string; properties: string[] }> = {
  email: {
    type: "emails",
    properties: ["hs_timestamp", "hs_email_subject", "hs_email_text", "hs_email_direction", "hubspot_owner_id"],
  },
  call: {
    type: "calls",
    properties: ["hs_timestamp", "hs_call_title", "hs_call_body", "hs_call_direction", "hubspot_owner_id"],
  },
  note: { type: "notes", properties: ["hs_timestamp", "hs_note_body", "hubspot_owner_id"] },
  meeting: { type: "meetings", properties: ["hs_timestamp", "hs_meeting_title", "hs_meeting_body", "hubspot_owner_id"] },
};

// --- Response shapes (only the parts we read) -------------------------------

interface HsObject {
  id: string;
  properties: Record<string, string | null | undefined>;
  createdAt?: string;
  updatedAt?: string;
  archived?: boolean;
  associations?: Record<string, { results?: Array<{ id: string; type?: string }> }>;
}
interface HsList {
  results: HsObject[];
  paging?: { next?: { after: string; link?: string } };
}
interface HsOwner {
  id: string;
  email?: string;
  firstName?: string;
  lastName?: string;
  archived: boolean;
}
interface HsOwnerList {
  results: HsOwner[];
  paging?: { next?: { after: string } };
}

// --- Mapping ------------------------------------------------------------------

function firstAssociation(obj: HsObject, type: string): string | null {
  return obj.associations?.[type]?.results?.[0]?.id ?? null;
}

export function mapContact(obj: HsObject): CrmContact {
  const p = obj.properties ?? {};
  return {
    id: obj.id,
    firstName: str(p.firstname),
    lastName: str(p.lastname),
    email: str(p.email),
    title: str(p.jobtitle),
    phone: str(p.phone),
    accountId: firstAssociation(obj, "companies"),
    ownerId: strOrNull(p.hubspot_owner_id),
    leadStatus: strOrNull(p.hs_lead_status),
    doNotContact: p.hs_email_optout === "true",
    createdAt: toIsoTimestamp(p.createdate ?? obj.createdAt),
    lastActivityAt: toIsoTimestamp(p.notes_last_updated),
  };
}

export function mapCompany(obj: HsObject): CrmAccount {
  const p = obj.properties ?? {};
  return {
    id: obj.id,
    name: str(p.name),
    domain: normalizeDomain(p.domain),
    industry: str(p.industry),
    employees: toNumberOrNull(p.numberofemployees),
    ownerId: strOrNull(p.hubspot_owner_id),
    createdAt: toIsoTimestamp(p.createdate ?? obj.createdAt),
    lastActivityAt: toIsoTimestamp(p.notes_last_updated),
  };
}

export function mapDeal(obj: HsObject, lossReasonProperty: string): CrmDeal {
  const p = obj.properties ?? {};
  const closed = p.hs_is_closed === "true";
  const won = p.hs_is_closed_won === "true";
  return {
    id: obj.id,
    name: str(p.dealname),
    accountId: firstAssociation(obj, "companies"),
    ownerId: strOrNull(p.hubspot_owner_id),
    stage: str(p.dealstage),
    status: won ? "won" : closed ? "lost" : "open",
    amount: toNumberOrNull(p.amount),
    closeDate: toIsoDate(p.closedate),
    createdAt: toIsoTimestamp(p.createdate ?? obj.createdAt),
    lastActivityAt: toIsoTimestamp(p.notes_last_updated),
    lossReason: strOrNull(p[lossReasonProperty]),
  };
}

function htmlToText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();
}

function mapDirection(kind: ActivityKind, value: string | null | undefined): "inbound" | "outbound" | null {
  if (!value) return null;
  if (kind === "email") return value === "INCOMING_EMAIL" ? "inbound" : value === "EMAIL" ? "outbound" : null;
  if (kind === "call") return value === "INBOUND" ? "inbound" : value === "OUTBOUND" ? "outbound" : null;
  return null;
}

export function mapActivity(kind: Exclude<ActivityKind, "task">, obj: HsObject): CrmActivity {
  const p = obj.properties ?? {};
  const subject =
    kind === "email" ? p.hs_email_subject : kind === "call" ? p.hs_call_title : kind === "meeting" ? p.hs_meeting_title : null;
  const body =
    kind === "email"
      ? str(p.hs_email_text)
      : kind === "call"
        ? htmlToText(str(p.hs_call_body))
        : kind === "meeting"
          ? htmlToText(str(p.hs_meeting_body))
          : htmlToText(str(p.hs_note_body));
  const direction = mapDirection(kind, kind === "email" ? p.hs_email_direction : kind === "call" ? p.hs_call_direction : null);
  return {
    id: obj.id,
    kind,
    direction,
    occurredAt: toIsoTimestamp(p.hs_timestamp ?? obj.createdAt),
    subject: strOrNull(subject),
    body,
    ownerId: strOrNull(p.hubspot_owner_id),
  };
}

// --- Errors -----------------------------------------------------------------

function describeError(status: number, body: unknown): { code?: CrmErrorCode; message?: string } {
  const b = (typeof body === "object" && body !== null ? body : {}) as {
    message?: string;
    category?: string;
    errorType?: string;
    policyName?: string;
  };
  const detail = typeof b.message === "string" ? ` ${b.message.slice(0, 300)}` : "";
  if (status === 401) return { code: "unauthorized", message: `HubSpot rejected the access token (401).${detail}` };
  if (status === 403) {
    return { code: "unauthorized", message: `HubSpot refused the request (403): the private app may lack a scope.${detail}` };
  }
  if (status === 429) {
    const policy = b.policyName ? ` Policy: ${b.policyName}.` : "";
    return { code: "rate_limited", message: `HubSpot rate limit reached (429).${policy}` };
  }
  if (status === 404) return { code: "not_found", message: `HubSpot found no such record (404).${detail}` };
  if (status >= 500 || status === 423) return { code: "unavailable", message: `HubSpot is unavailable (${status}).` };
  return { code: "invalid", message: `HubSpot rejected the request (${status}${b.category ? ` ${b.category}` : ""}).${detail}` };
}

// --- Connector ----------------------------------------------------------------

const isHubSpotId = (id: string) => /^\d+$/.test(id);

export function createHubSpotConnector(config: HubSpotConfig): CrmConnector {
  if (!config.accessToken) throw new CrmError("not_configured", "HUBSPOT_ACCESS_TOKEN is not set.", { provider: PROVIDER });
  const lossReasonProperty = config.lossReasonProperty || "closed_lost_reason";
  const dealProperties = [...BASE_DEAL_PROPERTIES, lossReasonProperty];
  const http: HttpClient = createHttpClient({
    provider: PROVIDER,
    baseUrl: config.baseUrl || "https://api.hubapi.com",
    authorization: async () => `Bearer ${config.accessToken}`,
    secrets: () => [config.accessToken],
    fetch: config.fetch,
    timeoutMs: config.timeoutMs,
    maxRetries: config.maxRetries,
    sleep: config.sleep,
    random: config.random,
    describeError,
  });
  const capabilities: Capabilities = { merge: ["contact", "account"], unwritableFields: {} };
  const writeProperty: Record<RecordKind, Record<string, string>> = {
    ...WRITE_PROPERTY,
    deal: { ...WRITE_PROPERTY.deal, lossReason: lossReasonProperty },
  };

  const requireId = (kind: string, id: string) => {
    if (!isHubSpotId(id)) throw new CrmError("invalid", `"${id}" is not a HubSpot ${kind} id.`, { provider: PROVIDER });
  };

  async function list<T>(
    type: string,
    properties: readonly string[],
    associations: readonly string[],
    map: (o: HsObject) => T,
    cursor: string | undefined,
    limit: number | undefined,
  ): Promise<Page<T>> {
    const res = await http.request<HsList>("GET", objectsPath(type), {
      query: {
        limit: clampLimit(limit, 100, 100),
        after: cursor,
        properties,
        associations: associations.length > 0 ? associations : undefined,
      },
    });
    return { items: res.results.map(map), nextCursor: res.paging?.next?.after ?? null };
  }

  async function getOne(
    type: string,
    id: string,
    properties: readonly string[],
    associations: readonly string[],
  ): Promise<HsObject | null> {
    if (!isHubSpotId(id)) return null;
    return http.request<HsObject | null>("GET", `${objectsPath(type)}/${id}`, {
      query: { properties, associations: associations.length > 0 ? associations : undefined },
      nullOn404: true,
    });
  }

  async function batchRead(type: string, ids: readonly string[], properties: readonly string[]): Promise<HsObject[]> {
    const out: HsObject[] = [];
    for (let i = 0; i < ids.length; i += 100) {
      const chunk = ids.slice(i, i + 100);
      const res = await http.request<{ results: HsObject[] }>("POST", `${objectsPath(type)}/batch/read`, {
        body: { properties, inputs: chunk.map((id) => ({ id })) },
      });
      out.push(...(res?.results ?? []));
    }
    return out;
  }

  const connector: CrmConnector = {
    provider: PROVIDER,
    capabilities,

    async listUsers(): Promise<CrmUser[]> {
      const users: CrmUser[] = [];
      for (const archived of [false, true]) {
        let after: string | undefined;
        do {
          const res = await http.request<HsOwnerList>("GET", OWNERS_PATH, { query: { limit: 100, after, archived } });
          for (const o of res.results) {
            const name = [o.firstName, o.lastName].filter(Boolean).join(" ") || o.email || o.id;
            users.push({ id: o.id, name, email: o.email ?? null, active: !o.archived && !archived });
          }
          after = res.paging?.next?.after;
        } while (after);
      }
      return users;
    },
    listContacts(options = {}) {
      return list("contacts", CONTACT_PROPERTIES, ["companies"], mapContact, options.cursor, options.limit);
    },
    listAccounts(options = {}) {
      return list("companies", COMPANY_PROPERTIES, [], mapCompany, options.cursor, options.limit);
    },
    async listDeals(options = {}) {
      if (options.accountId === undefined) {
        return list("deals", dealProperties, ["companies"], (o) => mapDeal(o, lossReasonProperty), options.cursor, options.limit);
      }
      // Deals of one company: read the company's deal associations, then the deals.
      const company = await getOne("companies", options.accountId, ["name"], ["deals"]);
      if (company === null) return { items: [], nextCursor: null };
      const ids = (company.associations?.deals?.results ?? []).map((r) => r.id);
      const unique = [...new Set(ids)];
      const deals = await batchRead("deals", unique, dealProperties);
      return {
        items: deals.map((o) => ({ ...mapDeal(o, lossReasonProperty), accountId: options.accountId ?? null })),
        nextCursor: null,
      };
    },
    async getContact(id) {
      const obj = await getOne("contacts", id, CONTACT_PROPERTIES, ["companies"]);
      return obj === null ? null : mapContact(obj);
    },
    async getAccount(id) {
      const obj = await getOne("companies", id, COMPANY_PROPERTIES, []);
      return obj === null ? null : mapCompany(obj);
    },
    async getDeal(id) {
      const obj = await getOne("deals", id, dealProperties, ["companies"]);
      return obj === null ? null : mapDeal(obj, lossReasonProperty);
    },
    async findContactByEmail(email) {
      const wanted = email.trim();
      if (!/^[^\s@]+@[^\s@]+$/.test(wanted)) return null;
      const obj = await http.request<HsObject | null>("GET", `${objectsPath("contacts")}/${encodeURIComponent(wanted)}`, {
        query: { idProperty: "email", properties: CONTACT_PROPERTIES, associations: ["companies"] },
        nullOn404: true,
      });
      return obj === null ? null : mapContact(obj);
    },
    async findAccountsByDomain(domain) {
      const wanted = normalizeDomain(domain);
      if (wanted === null) return [];
      const res = await http.request<HsList>("POST", `${objectsPath("companies")}/search`, {
        body: {
          filterGroups: [{ filters: [{ propertyName: "domain", operator: "EQ", value: wanted }] }],
          properties: COMPANY_PROPERTIES,
          limit: 100,
        },
      });
      return res.results.map(mapCompany).filter((a) => a.domain === wanted);
    },
    async listActivities(target, options = {}) {
      const kinds = (options.kinds ?? ["email", "call", "note", "meeting"]).filter(
        (k): k is Exclude<ActivityKind, "task"> => k !== "task",
      );
      const types = kinds.map((k) => ACTIVITY_OBJECT[k].type);
      const record = await getOne(OBJECT_TYPE[target.kind], target.id, ["hs_object_id"], types);
      if (record === null) return [];
      const activities: CrmActivity[] = [];
      for (const kind of kinds) {
        const { type, properties } = ACTIVITY_OBJECT[kind];
        const ids = [...new Set((record.associations?.[type]?.results ?? []).map((r) => r.id))];
        if (ids.length === 0) continue;
        for (const obj of await batchRead(type, ids, properties)) activities.push(mapActivity(kind, obj));
      }
      activities.sort((a, b) => (b.occurredAt ?? "").localeCompare(a.occurredAt ?? ""));
      return activities.slice(0, options.limit ?? 50);
    },

    async createNote(input) {
      const body = requireText(PROVIDER, "body", input.body, 65_536);
      requireId(input.target.kind, input.target.id);
      const res = await http.request<HsObject>("POST", objectsPath("notes"), {
        body: {
          properties: { hs_timestamp: new Date().toISOString(), hs_note_body: body },
          associations: [
            {
              to: { id: input.target.id },
              types: [{ associationCategory: "HUBSPOT_DEFINED", associationTypeId: NOTE_ASSOCIATION_TYPE[input.target.kind] }],
            },
          ],
        },
      });
      return { id: res.id };
    },
    async updateRecordFields(update) {
      checkFieldUpdate(PROVIDER, update, capabilities);
      requireId(update.kind, update.id);
      const properties: Record<string, string> = {};
      for (const [field, value] of Object.entries(update.fields)) {
        if (value === undefined) continue;
        const name = writeProperty[update.kind][field];
        if (name === undefined) throw new CrmError("unsupported", `No HubSpot property for ${field}.`, { provider: PROVIDER });
        properties[name] = field === "domain" ? (normalizeDomain(String(value)) ?? "") : String(value);
      }
      await http.request("PATCH", `${objectsPath(OBJECT_TYPE[update.kind])}/${update.id}`, { body: { properties } });
    },
    async mergeRecords(input) {
      if (input.kind !== "contact" && input.kind !== "account") {
        throw new CrmError("invalid", "Only contacts and accounts can be merged.", { provider: PROVIDER });
      }
      requireId(input.kind, input.keepId);
      requireId(input.kind, input.mergeId);
      if (input.keepId === input.mergeId) throw new CrmError("invalid", "keepId and mergeId must differ.", { provider: PROVIDER });
      const res = await http.request<HsObject>("POST", `${objectsPath(OBJECT_TYPE[input.kind])}/merge`, {
        body: { primaryObjectId: input.keepId, objectIdToMerge: input.mergeId },
      });
      return { survivorId: res?.id ?? input.keepId };
    },
    async setDoNotContact(contactId) {
      const contact = await connector.getContact(contactId);
      if (contact === null) throw new CrmError("not_found", `No HubSpot contact ${contactId}.`, { provider: PROVIDER, status: 404 });
      if (contact.email === "") {
        throw new CrmError("invalid", `HubSpot contact ${contactId} has no email address to unsubscribe.`, { provider: PROVIDER });
      }
      await http.request("POST", unsubscribeAllPath(contact.email), { query: { channel: "EMAIL" } });
    },
  };
  return connector;
}
