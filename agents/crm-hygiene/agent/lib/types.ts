// Shared types for the CRM hygiene agent. No eve imports here: everything in
// agent/lib is plain TypeScript so it can be unit-tested without a model.

export const RECORD_KINDS = ["contact", "account"] as const;
export type RecordKind = (typeof RECORD_KINDS)[number];

/** The answer that keeps both records of a pair untouched. */
export const LEAVE_BOTH = "LEAVE_BOTH";

export interface User {
  id: string;
  name: string;
  active: boolean;
}

export interface Contact {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  title: string;
  phone: string;
  /** null when the contact is not attached to an account. */
  accountId: string | null;
  ownerId: string;
  /** Set when the billing system points at this record. Such a record must survive a merge. */
  billingId: string | null;
  createdAt: string;
  lastActivityAt: string | null;
}

export interface Account {
  id: string;
  name: string;
  domain: string;
  industry: string;
  ownerId: string;
  billingId: string | null;
  createdAt: string;
  lastActivityAt: string | null;
}

export interface CrmSnapshot {
  /** Matches anything written like one of this CRM's record ids. See CrmProvider. */
  recordIdPattern: RegExp;
  contacts: readonly Contact[];
  accounts: readonly Account[];
  users: readonly User[];
}

export type MatchReason = "email" | "name_and_domain" | "domain";

export interface DuplicatePair {
  /** Stable id, for example "contact:c_201+c_202". The two ids are sorted. */
  pairId: string;
  kind: RecordKind;
  ids: readonly [string, string];
  matchedOn: readonly MatchReason[];
}

export interface MissingFields {
  kind: RecordKind;
  id: string;
  fields: readonly string[];
}

/**
 * A required field that is filled but holds no usable value: a contact email
 * that is not one address ("n/a"), or an account domain that is not a host
 * name ("tallgrass"). Such a record cannot be matched as a duplicate.
 */
export interface InvalidField {
  kind: RecordKind;
  id: string;
  field: string;
  value: string;
}

/** A contact whose accountId is set but points at no account. */
export interface UnknownAccountLink {
  id: string;
  accountId: string;
}

export interface OwnerProblem {
  kind: RecordKind;
  id: string;
  ownerId: string;
  /** "inactive": the user exists but is marked inactive. "unknown": no such user. */
  reason: "inactive" | "unknown";
}

/** One record of a pair, with the facts the model weighs when choosing which to keep. */
export interface PairRecordFacts {
  record: Contact | Account;
  filledFieldCount: number;
  billingLinked: boolean;
  ownerStatus: "active" | "inactive" | "unknown" | "missing";
}

export interface ScannedPair extends DuplicatePair {
  records: readonly [PairRecordFacts, PairRecordFacts];
  /** Record ids that may survive a merge. Empty when neither may be discarded. */
  allowedKeepIds: readonly string[];
  /** The record with the later lastActivityAt. null when equal or when neither has a readable date. */
  moreRecentlyActiveId: string | null;
  /** The record with the earlier createdAt. null when equal or when a date is unreadable. */
  olderId: string | null;
}

/** An approved merge on file. The discarded record no longer counts as a CRM record. */
export interface RecordedMerge {
  /** The id of the recorded write. */
  id: string;
  kind: RecordKind;
  pairId: string;
  keepId: string;
  discardId: string;
}

/** An approved field update on file. Its value replaces the provider's value. */
export interface RecordedFieldUpdate {
  /** The id of the recorded write. */
  id: string;
  kind: RecordKind;
  recordId: string;
  field: string;
  value: string;
}

/** A recorded merge whose discarded record the CRM still returns. */
export interface MergedPair {
  pairId: string;
  kind: RecordKind;
  keepId: string;
  discardId: string;
  writeId: string;
}

/** Counts of records and open problems. Records merged away by a recorded merge are left out. */
export interface ScanCounts {
  contacts: number;
  accounts: number;
  duplicateContactPairs: number;
  duplicateAccountPairs: number;
  pairsAlreadyMerged: number;
  recordsWithMissingFields: number;
  recordsWithInvalidFields: number;
  contactsWithUnknownAccount: number;
  recordsWithOwnerProblems: number;
}

export interface HygieneScan {
  counts: ScanCounts;
  /** Open duplicate pairs. A pair with a merged-away record is not listed. */
  duplicates: readonly ScannedPair[];
  mergedPairs: readonly MergedPair[];
  missingFields: readonly MissingFields[];
  /** One row per filled required field whose value is not valid. */
  invalidFields: readonly InvalidField[];
  unknownAccountLinks: readonly UnknownAccountLink[];
  ownerProblems: readonly OwnerProblem[];
}

export type Check = { ok: true } | { ok: false; problem: string; allowedValues: readonly string[] };

export interface FieldUpdate {
  kind: RecordKind;
  id: string;
  field: string;
  value: string;
}
