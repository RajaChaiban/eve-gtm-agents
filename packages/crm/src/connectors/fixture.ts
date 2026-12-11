// In-memory connector. Contacts nothing; every write changes only this object's
// copy of the data and is appended to `writes`, so tests can assert on it.
// This is what CRM_PROVIDER=fixture (or unset) returns.

import { CrmError } from "../errors.ts";
import { checkFieldUpdate, normalizeDomain, requireText } from "../fields.ts";
import type {
  Capabilities,
  CreateNoteInput,
  CrmAccount,
  CrmActivity,
  CrmConnector,
  CrmContact,
  CrmDeal,
  CrmUser,
  FieldUpdate,
  ListOptions,
  MergeInput,
  Page,
  RecordRef,
} from "../types.ts";

export interface FixtureData {
  users?: CrmUser[];
  contacts?: CrmContact[];
  accounts?: CrmAccount[];
  deals?: CrmDeal[];
  /** Activities keyed by "<kind>:<id>", for example "contact:c_1". */
  activities?: Record<string, CrmActivity[]>;
}

export type FixtureWrite =
  | { type: "note"; id: string; target: RecordRef; body: string; title: string | null }
  | ({ type: "field_update" } & FieldUpdate)
  | ({ type: "merge" } & MergeInput)
  | { type: "do_not_contact"; contactId: string };

export interface FixtureConnector extends CrmConnector {
  /** Every write made through this connector, in order. */
  readonly writes: FixtureWrite[];
}

const PROVIDER = "fixture";

function page<T>(items: readonly T[], options: ListOptions = {}, defaultLimit = 100): Page<T> {
  const start = options.cursor ? Number(options.cursor) : 0;
  if (!Number.isInteger(start) || start < 0) throw new CrmError("invalid", "Unknown cursor.", { provider: PROVIDER });
  const limit = options.limit ?? defaultLimit;
  const slice = items.slice(start, start + limit);
  const next = start + limit < items.length ? String(start + limit) : null;
  return { items: slice.map((item) => structuredClone(item)), nextCursor: next };
}

export function createFixtureConnector(seed: FixtureData = {}): FixtureConnector {
  const data = structuredClone({
    users: seed.users ?? [],
    contacts: seed.contacts ?? [],
    accounts: seed.accounts ?? [],
    deals: seed.deals ?? [],
    activities: seed.activities ?? {},
  });
  const writes: FixtureWrite[] = [];
  let noteSeq = 0;
  const capabilities: Capabilities = { merge: ["contact", "account"], unwritableFields: {} };

  const table = (kind: "contact" | "account" | "deal"): Array<{ id: string }> =>
    kind === "contact" ? data.contacts : kind === "account" ? data.accounts : data.deals;
  const mustFind = (kind: "contact" | "account" | "deal", id: string): Record<string, unknown> => {
    const row = table(kind).find((r) => r.id === id);
    if (!row) throw new CrmError("not_found", `No ${kind} with id ${id}.`, { provider: PROVIDER, status: 404 });
    return row as unknown as Record<string, unknown>;
  };
  const clone = <T>(value: T | undefined): T | null => (value === undefined ? null : structuredClone(value));

  return {
    provider: PROVIDER,
    capabilities,
    writes,

    async listUsers() {
      return structuredClone(data.users);
    },
    async listContacts(options) {
      return page(data.contacts, options);
    },
    async listAccounts(options) {
      return page(data.accounts, options);
    },
    async listDeals(options = {}) {
      const rows = options.accountId ? data.deals.filter((d) => d.accountId === options.accountId) : data.deals;
      return page(rows, options);
    },
    async getContact(id) {
      return clone(data.contacts.find((c) => c.id === id));
    },
    async getAccount(id) {
      return clone(data.accounts.find((a) => a.id === id));
    },
    async getDeal(id) {
      return clone(data.deals.find((d) => d.id === id));
    },
    async findContactByEmail(email) {
      const wanted = email.trim().toLowerCase();
      return clone(data.contacts.find((c) => c.email.toLowerCase() === wanted && wanted !== ""));
    },
    async findAccountsByDomain(domain) {
      const wanted = normalizeDomain(domain);
      if (wanted === null) return [];
      return structuredClone(data.accounts.filter((a) => normalizeDomain(a.domain) === wanted));
    },
    async listActivities(target, options = {}) {
      const all = data.activities[`${target.kind}:${target.id}`] ?? [];
      const kinds = options.kinds;
      return structuredClone(
        all
          .filter((a) => !kinds || kinds.includes(a.kind))
          .sort((a, b) => (b.occurredAt ?? "").localeCompare(a.occurredAt ?? ""))
          .slice(0, options.limit ?? 50),
      );
    },

    async createNote(input: CreateNoteInput) {
      const body = requireText(PROVIDER, "body", input.body, 65_536);
      mustFind(input.target.kind, input.target.id);
      const id = `note_${++noteSeq}`;
      const key = `${input.target.kind}:${input.target.id}`;
      (data.activities[key] ??= []).push({
        id,
        kind: "note",
        direction: null,
        occurredAt: new Date().toISOString(),
        subject: input.title ?? null,
        body,
        ownerId: null,
      });
      writes.push({ type: "note", id, target: { ...input.target }, body, title: input.title ?? null });
      return { id };
    },
    async updateRecordFields(update) {
      checkFieldUpdate(PROVIDER, update, capabilities);
      const row = mustFind(update.kind, update.id);
      for (const [field, value] of Object.entries(update.fields)) {
        if (value === undefined) continue;
        row[field] = field === "domain" ? normalizeDomain(value as string) : value;
      }
      writes.push({ type: "field_update", ...structuredClone(update) } as FixtureWrite);
    },
    async mergeRecords(input) {
      if (input.keepId === input.mergeId) {
        throw new CrmError("invalid", "keepId and mergeId must differ.", { provider: PROVIDER });
      }
      mustFind(input.kind, input.keepId);
      mustFind(input.kind, input.mergeId);
      if (input.kind === "contact") {
        data.contacts = data.contacts.filter((c) => c.id !== input.mergeId);
      } else {
        data.accounts = data.accounts.filter((a) => a.id !== input.mergeId);
        for (const c of data.contacts) if (c.accountId === input.mergeId) c.accountId = input.keepId;
        for (const d of data.deals) if (d.accountId === input.mergeId) d.accountId = input.keepId;
      }
      writes.push({ type: "merge", ...input });
      return { survivorId: input.keepId };
    },
    async setDoNotContact(contactId) {
      const row = mustFind("contact", contactId);
      row.doNotContact = true;
      writes.push({ type: "do_not_contact", contactId });
    },
  };
}
