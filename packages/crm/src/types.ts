// The normalized CRM model and the CrmConnector interface every CRM implements.
//
// Plain TypeScript only (no enums, no parameter properties) so Node can run it
// with type stripping, exactly like the agents' own lib/ code.

export const RECORD_KINDS = ["contact", "account", "deal"] as const;
/** contact = HubSpot contact / Salesforce Contact; account = company / Account; deal = deal / Opportunity. */
export type RecordKind = (typeof RECORD_KINDS)[number];

export interface RecordRef {
  kind: RecordKind;
  id: string;
}

/** A CRM user who can own records. `active: false` covers deactivated users and archived owners. */
export interface CrmUser {
  id: string;
  name: string;
  email: string | null;
  active: boolean;
}

export interface CrmContact {
  id: string;
  firstName: string;
  lastName: string;
  /** "" when the record has no email. */
  email: string;
  title: string;
  phone: string;
  /** The primary account (company), or null when none is linked. */
  accountId: string | null;
  ownerId: string | null;
  /** The CRM's own lead-status value as stored (HubSpot hs_lead_status). null when the CRM has none. */
  leadStatus: string | null;
  /** True when the CRM marks the person as opted out of email (or calls). */
  doNotContact: boolean;
  /** ISO 8601 timestamps, or null when the CRM did not return one. */
  createdAt: string | null;
  lastActivityAt: string | null;
}

export interface CrmAccount {
  id: string;
  name: string;
  /** Bare host name, lower case, no scheme or "www." (Salesforce: derived from Website). */
  domain: string | null;
  industry: string;
  employees: number | null;
  ownerId: string | null;
  createdAt: string | null;
  lastActivityAt: string | null;
}

export type DealStatus = "open" | "won" | "lost";

export interface CrmDeal {
  id: string;
  name: string;
  accountId: string | null;
  ownerId: string | null;
  /** The CRM's stage value as stored (HubSpot: internal stage id; Salesforce: StageName). */
  stage: string;
  status: DealStatus;
  amount: number | null;
  /** YYYY-MM-DD: expected close date while open, actual close date once closed. */
  closeDate: string | null;
  createdAt: string | null;
  lastActivityAt: string | null;
  /** Free text or picklist value, from the configured loss-reason field. null when unset or not configured. */
  lossReason: string | null;
}

export const ACTIVITY_KINDS = ["email", "call", "note", "meeting", "task"] as const;
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];

/** One engagement on a record's timeline: an email, a logged call, a note, a meeting. */
export interface CrmActivity {
  id: string;
  kind: ActivityKind;
  /** From the CRM user's side. null when the CRM does not say. */
  direction: "inbound" | "outbound" | null;
  /** ISO 8601. */
  occurredAt: string | null;
  subject: string | null;
  /** Plain text where the CRM has it: email text, call notes, note body. */
  body: string;
  ownerId: string | null;
}

/** One page of a list. Pass `nextCursor` back as `cursor` to get the next page; null means the last page. */
export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

export interface ListOptions {
  /** Opaque cursor from a previous page. */
  cursor?: string;
  /** Page size hint. Connectors clamp it to what the CRM allows. */
  limit?: number;
}

export interface ListDealsOptions extends ListOptions {
  /** Only deals linked to this account. */
  accountId?: string;
}

export interface ListActivitiesOptions {
  kinds?: readonly ActivityKind[];
  /** At most this many, newest first. Default 50. */
  limit?: number;
}

// ---------------------------------------------------------------------------
// Writes: an explicit allowlist of normalized fields per record kind. A field
// not listed here cannot be written through the connector, whatever the model
// asks for. Connectors re-check this at runtime (see fields.ts).
// ---------------------------------------------------------------------------

export const WRITABLE_FIELDS = {
  contact: ["firstName", "lastName", "email", "title", "phone", "ownerId", "leadStatus"],
  account: ["name", "domain", "industry", "ownerId"],
  deal: ["name", "stage", "amount", "closeDate", "ownerId", "lossReason"],
} as const;

export type ContactField = (typeof WRITABLE_FIELDS.contact)[number];
export type AccountField = (typeof WRITABLE_FIELDS.account)[number];
export type DealField = (typeof WRITABLE_FIELDS.deal)[number];

/** `amount` is a number; every other writable field is a string. */
export type FieldValues<F extends string> = { [K in F]?: K extends "amount" ? number : string };

export type FieldUpdate =
  | { kind: "contact"; id: string; fields: FieldValues<ContactField> }
  | { kind: "account"; id: string; fields: FieldValues<AccountField> }
  | { kind: "deal"; id: string; fields: FieldValues<DealField> };

export interface CreateNoteInput {
  /** The record the note is attached to. */
  target: RecordRef;
  body: string;
  /** Optional title (Salesforce Note.Title). Defaults to the first line of the body. */
  title?: string;
}

export interface MergeInput {
  kind: "contact" | "account";
  /** The record that survives. */
  keepId: string;
  /** The record merged into keepId and removed. */
  mergeId: string;
}

export interface Capabilities {
  /** Record kinds this connector can merge. Empty when the CRM's API has no merge. */
  merge: readonly ("contact" | "account")[];
  /** Normalized fields this connector cannot write, on top of the shared allowlist. */
  unwritableFields: { readonly [K in RecordKind]?: readonly string[] };
}

/**
 * The one interface every CRM implements. Reads never throw for "not found":
 * get/find return null instead. Every other failure is a CrmError with a code
 * from errors.ts. No method ever returns or logs a credential.
 */
export interface CrmConnector {
  /** "fixture", "hubspot", "salesforce", ... */
  readonly provider: string;
  readonly capabilities: Capabilities;

  // Reads -------------------------------------------------------------------
  /** Every user who can own records, active or not. */
  listUsers(): Promise<CrmUser[]>;
  listContacts(options?: ListOptions): Promise<Page<CrmContact>>;
  listAccounts(options?: ListOptions): Promise<Page<CrmAccount>>;
  listDeals(options?: ListDealsOptions): Promise<Page<CrmDeal>>;
  getContact(id: string): Promise<CrmContact | null>;
  getAccount(id: string): Promise<CrmAccount | null>;
  getDeal(id: string): Promise<CrmDeal | null>;
  /** Exact match, case ignored. */
  findContactByEmail(email: string): Promise<CrmContact | null>;
  /** Accounts whose domain equals this host name (case and "www." ignored). */
  findAccountsByDomain(domain: string): Promise<CrmAccount[]>;
  /** Emails, calls, notes and meetings on one record, newest first. */
  listActivities(target: RecordRef, options?: ListActivitiesOptions): Promise<CrmActivity[]>;

  // Writes (each one narrow; call only after a person approved it) ----------
  /** Attach a note to a contact, account or deal. Returns the new note's id. */
  createNote(input: CreateNoteInput): Promise<{ id: string }>;
  /** Set allowlisted fields on one record. Unknown or unwritable fields are refused with code "invalid". */
  updateRecordFields(update: FieldUpdate): Promise<void>;
  /** Merge mergeId into keepId. Code "unsupported" when the CRM's API has no merge. */
  mergeRecords(input: MergeInput): Promise<{ survivorId: string }>;
  /** Opt the contact out of email (and calls, where the CRM has a field for it). Never clears an opt-out. */
  setDoNotContact(contactId: string): Promise<void>;
}
