// The fixed rules. Pure functions: same input, same output, no I/O, no model.
// Every function here has unit tests in ../../tests/rules.test.ts.

import { LEAVE_BOTH } from "./types.ts";
import type {
  Account,
  Check,
  Contact,
  CrmSnapshot,
  DuplicatePair,
  FieldUpdate,
  HygieneScan,
  InvalidField,
  MatchReason,
  MergedPair,
  MissingFields,
  OwnerProblem,
  PairRecordFacts,
  RecordedFieldUpdate,
  RecordedMerge,
  RecordKind,
  ScannedPair,
  UnknownAccountLink,
  User,
} from "./types.ts";

export const REQUIRED_FIELDS = {
  contact: ["firstName", "lastName", "email", "accountId", "ownerId"],
  account: ["name", "domain", "industry", "ownerId"],
} as const satisfies Record<RecordKind, readonly string[]>;

/** Fields counted when comparing how complete two records are. */
const COMPLETENESS_FIELDS = {
  contact: ["firstName", "lastName", "email", "title", "phone", "accountId", "ownerId"],
  account: ["name", "domain", "industry", "ownerId"],
} as const satisfies Record<RecordKind, readonly string[]>;

export const SUMMARY_MAX_WORDS = 120;
export const HIGHLIGHT_MAX_WORDS = 25;

/**
 * Mail providers that many unrelated people share. An address there says
 * nothing about the person's company, so it never counts as a company domain.
 * freemail.example is the invented one used in tests.
 */
export const SHARED_MAIL_DOMAINS: readonly string[] = [
  "freemail.example",
  "gmail.com",
  "googlemail.com",
  "outlook.com",
  "hotmail.com",
  "live.com",
  "yahoo.com",
  "icloud.com",
  "aol.com",
  "gmx.com",
  "proton.me",
  "protonmail.com",
];

// ---------- normalisation ----------

// ASCII only. An internationalised domain must be given in its punycode form,
// and an address with non-ASCII letters before the "@" is not accepted.
const HOST = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;
const EMAIL_LOCAL = /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/;

function splitEmail(raw: string): { local: string; domain: string } | null {
  const text = raw.trim().toLowerCase();
  const at = text.lastIndexOf("@");
  if (at < 1) return null;
  const local = text.slice(0, at);
  const domain = text.slice(at + 1).replace(/\.$/, "");
  return EMAIL_LOCAL.test(local) && HOST.test(domain) ? { local, domain } : null;
}

/**
 * The address as it should be stored: trimmed, lower-cased, no trailing dot.
 * Returns null for blank text and for anything that is not exactly one address
 * ("mailto:a@x.example", "<a@x.example>", "a@x..example").
 */
export function cleanEmail(raw: string): string | null {
  const parts = splitEmail(raw);
  return parts === null ? null : `${parts.local}@${parts.domain}`;
}

/**
 * The key two addresses are compared by: cleanEmail without the "+tag".
 * Returns null where cleanEmail does, so blanks never match each other.
 */
export function normalizeEmail(raw: string): string | null {
  const parts = splitEmail(raw);
  if (parts === null) return null;
  const local = parts.local.replace(/\+.*$/, "");
  return local === "" ? null : `${local}@${parts.domain}`;
}

/** The domain part of an address, or null when the text is not an address. */
export function emailDomain(raw: string): string | null {
  return splitEmail(raw)?.domain ?? null;
}

/**
 * Strip protocol, path, port, "www.", a trailing dot and case. Returns null
 * unless what is left is a host name with at least two labels.
 */
export function normalizeDomain(raw: string): string | null {
  const text = raw
    .trim()
    .toLowerCase()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//, "")
    .replace(/[/?#].*$/, "")
    .replace(/:\d+$/, "")
    .replace(/^www\./, "")
    .replace(/\.$/, "");
  return HOST.test(text) ? text : null;
}

/**
 * The key two names are compared by. Case, Latin accents, apostrophes, other
 * punctuation and spacing are ignored; letters and digits of every script are
 * kept. Only the accent block U+0300-036F is removed: marks of other scripts
 * (for example Devanagari vowel signs) are part of the name. Null when nothing is left.
 */
export function normalizeName(firstName: string, lastName: string): string | null {
  const text = `${firstName} ${lastName}`
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/['’‘ʼ`]/g, "")
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  return text === "" ? null : text;
}

/**
 * The company domain of a contact: its account's domain, else its email
 * domain. A shared mail provider is not a company, so it gives null.
 */
export function contactCompanyDomain(contact: Contact, accounts: readonly Account[]): string | null {
  const account = contact.accountId === null ? undefined : accounts.find((a) => a.id === contact.accountId);
  const fromAccount = account ? normalizeDomain(account.domain) : null;
  if (fromAccount !== null) return fromAccount;
  const fromEmail = emailDomain(contact.email);
  return fromEmail !== null && SHARED_MAIL_DOMAINS.includes(fromEmail) ? null : fromEmail;
}

// ---------- duplicates ----------

export function makePairId(kind: RecordKind, idA: string, idB: string): string {
  const [first, second] = [idA, idB].sort();
  return `${kind}:${first}+${second}`;
}

/** The other record id in a pairId, or null when `id` is not one of its two ids. */
export function otherIdInPair(pairId: string, id: string): string | null {
  const ids = pairId.slice(pairId.indexOf(":") + 1);
  if (ids.startsWith(`${id}+`)) return ids.slice(id.length + 1) || null;
  if (ids.endsWith(`+${id}`)) return ids.slice(0, -(id.length + 1)) || null;
  return null;
}

function makePair(kind: RecordKind, idA: string, idB: string, matchedOn: MatchReason[]): DuplicatePair {
  const [first, second] = [idA, idB].sort() as [string, string];
  return { pairId: makePairId(kind, idA, idB), kind, ids: [first, second], matchedOn };
}

/**
 * Two contacts are duplicates when their normalised emails are equal, or when
 * their normalised names and company domains are both equal. Every matching
 * pair is returned once, sorted by pairId.
 */
export function findDuplicateContacts(
  contacts: readonly Contact[],
  accounts: readonly Account[],
): DuplicatePair[] {
  const keys = contacts.map((contact) => {
    const name = normalizeName(contact.firstName, contact.lastName);
    const domain = contactCompanyDomain(contact, accounts);
    return {
      id: contact.id,
      email: normalizeEmail(contact.email),
      nameAndDomain: name !== null && domain !== null ? `${name}|${domain}` : null,
    };
  });
  const pairs: DuplicatePair[] = [];
  for (let i = 0; i < keys.length; i++) {
    for (let j = i + 1; j < keys.length; j++) {
      const a = keys[i]!;
      const b = keys[j]!;
      if (a.id === b.id) continue;
      const matchedOn: MatchReason[] = [];
      if (a.email !== null && a.email === b.email) matchedOn.push("email");
      if (a.nameAndDomain !== null && a.nameAndDomain === b.nameAndDomain) matchedOn.push("name_and_domain");
      if (matchedOn.length > 0) pairs.push(makePair("contact", a.id, b.id, matchedOn));
    }
  }
  return pairs.sort((x, y) => x.pairId.localeCompare(y.pairId));
}

/** Two accounts are duplicates when their normalised domains are equal. Blank domains never match. */
export function findDuplicateAccounts(accounts: readonly Account[]): DuplicatePair[] {
  const pairs: DuplicatePair[] = [];
  for (let i = 0; i < accounts.length; i++) {
    for (let j = i + 1; j < accounts.length; j++) {
      const a = accounts[i]!;
      const b = accounts[j]!;
      if (a.id === b.id) continue;
      const domain = normalizeDomain(a.domain);
      if (domain !== null && domain === normalizeDomain(b.domain)) {
        pairs.push(makePair("account", a.id, b.id, ["domain"]));
      }
    }
  }
  return pairs.sort((x, y) => x.pairId.localeCompare(y.pairId));
}

// ---------- required fields ----------

function isBlank(value: unknown): boolean {
  return value === null || value === undefined || (typeof value === "string" && value.trim() === "");
}

function fieldValue(record: Contact | Account, field: string): unknown {
  return (record as unknown as Record<string, unknown>)[field];
}

/** The required fields of one record that are empty, in the order of REQUIRED_FIELDS. */
export function missingRequiredFields(kind: RecordKind, record: Contact | Account): string[] {
  return REQUIRED_FIELDS[kind].filter((field) => isBlank(fieldValue(record, field)));
}

/** Every record with at least one empty required field. Contacts first, then accounts. */
export function findMissingFields(contacts: readonly Contact[], accounts: readonly Account[]): MissingFields[] {
  const rows: MissingFields[] = [];
  for (const contact of contacts) {
    const fields = missingRequiredFields("contact", contact);
    if (fields.length > 0) rows.push({ kind: "contact", id: contact.id, fields });
  }
  for (const account of accounts) {
    const fields = missingRequiredFields("account", account);
    if (fields.length > 0) rows.push({ kind: "account", id: account.id, fields });
  }
  return rows;
}

/** Required fields whose value must also be valid: an email must be one address, a domain a host name. */
const VALUE_CHECKS: Record<RecordKind, Record<string, (raw: string) => string | null>> = {
  contact: { email: cleanEmail },
  account: { domain: normalizeDomain },
};

/**
 * The required fields of one record that are filled but not valid, for
 * example email "n/a" or domain "tallgrass". A blank field is missing instead.
 */
export function invalidRequiredFields(kind: RecordKind, record: Contact | Account): string[] {
  return Object.entries(VALUE_CHECKS[kind]).flatMap(([field, valid]) => {
    const value = fieldValue(record, field);
    return typeof value === "string" && !isBlank(value) && valid(value) === null ? [field] : [];
  });
}

/** One row per filled but invalid required field. Contacts first, then accounts. */
export function findInvalidFields(contacts: readonly Contact[], accounts: readonly Account[]): InvalidField[] {
  const rows = (kind: RecordKind, records: readonly (Contact | Account)[]) =>
    records.flatMap((record) =>
      invalidRequiredFields(kind, record).map((field) => ({
        kind,
        id: record.id,
        field,
        value: String(fieldValue(record, field)),
      })),
    );
  return [...rows("contact", contacts), ...rows("account", accounts)];
}

/** Contacts whose accountId is set but points at no account. A blank accountId is a missing field instead. */
export function findUnknownAccountLinks(
  contacts: readonly Contact[],
  accounts: readonly Account[],
): UnknownAccountLink[] {
  const accountIds = new Set(accounts.map((a) => a.id));
  return contacts.flatMap((contact) =>
    contact.accountId !== null && !isBlank(contact.accountId) && !accountIds.has(contact.accountId)
      ? [{ id: contact.id, accountId: contact.accountId }]
      : [],
  );
}

// ---------- owners ----------

export function ownerStatus(ownerId: string, users: readonly User[]): PairRecordFacts["ownerStatus"] {
  if (isBlank(ownerId)) return "missing";
  const user = users.find((u) => u.id === ownerId.trim());
  if (!user) return "unknown";
  return user.active ? "active" : "inactive";
}

/**
 * Records whose owner is marked inactive or is not a known user. A blank
 * owner is not listed here: it is a missing required field instead.
 */
export function findOwnerProblems(
  contacts: readonly Contact[],
  accounts: readonly Account[],
  users: readonly User[],
): OwnerProblem[] {
  const rows: OwnerProblem[] = [];
  const check = (kind: RecordKind, record: Contact | Account) => {
    const status = ownerStatus(record.ownerId, users);
    if (status === "inactive" || status === "unknown") {
      rows.push({ kind, id: record.id, ownerId: record.ownerId, reason: status });
    }
  };
  for (const contact of contacts) check("contact", contact);
  for (const account of accounts) check("account", account);
  return rows;
}

// ---------- merge rules ----------

export function filledFieldCount(kind: RecordKind, record: Contact | Account): number {
  return COMPLETENESS_FIELDS[kind].filter((field) => !isBlank(fieldValue(record, field))).length;
}

/**
 * Which record of a pair may survive a merge. A record linked to billing must
 * survive: if one is linked, only it may be kept; if both are, neither may be
 * discarded and the list is empty.
 */
export function allowedKeepIds(
  a: { id: string; billingId: string | null },
  b: { id: string; billingId: string | null },
): string[] {
  const aLinked = !isBlank(a.billingId);
  const bLinked = !isBlank(b.billingId);
  if (aLinked && bLinked) return [];
  if (aLinked) return [a.id];
  if (bLinked) return [b.id];
  return [a.id, b.id];
}

function findRecord(snapshot: CrmSnapshot, kind: RecordKind, id: string): Contact | Account | undefined {
  const list: readonly (Contact | Account)[] = kind === "contact" ? snapshot.contacts : snapshot.accounts;
  return list.find((record) => record.id === id);
}

function time(value: string | null): number | null {
  if (value === null) return null;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? null : parsed;
}

function moreRecentlyActiveId(a: Contact | Account, b: Contact | Account): string | null {
  const [ta, tb] = [time(a.lastActivityAt), time(b.lastActivityAt)];
  if (ta === tb) return null;
  if (ta === null) return b.id;
  if (tb === null) return a.id;
  return ta > tb ? a.id : b.id;
}

function olderId(a: Contact | Account, b: Contact | Account): string | null {
  const [ta, tb] = [time(a.createdAt), time(b.createdAt)];
  if (ta === null || tb === null || ta === tb) return null;
  return ta < tb ? a.id : b.id;
}

/**
 * The snapshot as it stands once the recorded merges are applied: discarded
 * records are gone, and contacts of a discarded account belong to the account
 * that was kept. The input is not changed.
 */
export function applyRecordedMerges(snapshot: CrmSnapshot, merges: readonly RecordedMerge[]): CrmSnapshot {
  if (merges.length === 0) return snapshot;
  const keptFor = { contact: new Map<string, string>(), account: new Map<string, string>() };
  for (const merge of merges) keptFor[merge.kind].set(merge.discardId, merge.keepId);
  const survivingAccount = (id: string): string => {
    const seen = new Set<string>();
    let current = id;
    while (keptFor.account.has(current) && !seen.has(current)) {
      seen.add(current);
      current = keptFor.account.get(current)!;
    }
    return current;
  };
  return {
    ...snapshot,
    accounts: snapshot.accounts.filter((account) => !keptFor.account.has(account.id)),
    contacts: snapshot.contacts
      .filter((contact) => !keptFor.contact.has(contact.id))
      .map((contact) =>
        contact.accountId !== null && keptFor.account.has(contact.accountId)
          ? { ...contact, accountId: survivingAccount(contact.accountId) }
          : contact,
      ),
  };
}

/**
 * The snapshot as it stands once the recorded field updates are applied: each
 * update's value replaces the provider's value, the latest update of a record
 * and field winning. Only required fields can be set (every field an update
 * may fix is one); other fields, unknown kinds and unknown records are
 * ignored. Apply these before the merges, so an accountId set to an account
 * that was later merged away follows the merge. The input is not changed.
 */
export function applyRecordedFieldUpdates(snapshot: CrmSnapshot, updates: readonly RecordedFieldUpdate[]): CrmSnapshot {
  if (updates.length === 0) return snapshot;
  const changes = { contact: new Map<string, Record<string, string>>(), account: new Map<string, Record<string, string>>() };
  for (const update of updates) {
    if (update.kind !== "contact" && update.kind !== "account") continue;
    if (!(REQUIRED_FIELDS[update.kind] as readonly string[]).includes(update.field)) continue;
    const byRecord = changes[update.kind];
    byRecord.set(update.recordId, { ...byRecord.get(update.recordId), [update.field]: update.value });
  }
  const patch = <T extends { id: string }>(records: readonly T[], byRecord: Map<string, Record<string, string>>): T[] =>
    records.map((record) => (byRecord.has(record.id) ? { ...record, ...byRecord.get(record.id) } : record));
  return {
    ...snapshot,
    contacts: patch(snapshot.contacts, changes.contact),
    accounts: patch(snapshot.accounts, changes.account),
  };
}

/**
 * Run every rule over a snapshot. This is what the scan tool returns. Pass the
 * merges already on file: their discarded records are left out of every
 * finding and count, and are listed under mergedPairs while the CRM still returns them.
 */
export function scanCrm(snapshot: CrmSnapshot, merges: readonly RecordedMerge[] = []): HygieneScan {
  const live = applyRecordedMerges(snapshot, merges);
  const mergedPairs: MergedPair[] = merges
    .filter((merge) => findRecord(snapshot, merge.kind, merge.discardId) !== undefined)
    .map((merge) => ({
      pairId: merge.pairId,
      kind: merge.kind,
      keepId: merge.keepId,
      discardId: merge.discardId,
      writeId: merge.id,
    }));
  const contactPairs = findDuplicateContacts(live.contacts, live.accounts);
  const accountPairs = findDuplicateAccounts(live.accounts);
  const duplicates: ScannedPair[] = [...contactPairs, ...accountPairs].map((pair) => {
    const facts = pair.ids.map((id): PairRecordFacts => {
      const record = findRecord(live, pair.kind, id)!;
      return {
        record,
        filledFieldCount: filledFieldCount(pair.kind, record),
        billingLinked: !isBlank(record.billingId),
        ownerStatus: ownerStatus(record.ownerId, live.users),
      };
    }) as [PairRecordFacts, PairRecordFacts];
    const [a, b] = [facts[0].record, facts[1].record];
    return {
      ...pair,
      records: facts,
      allowedKeepIds: allowedKeepIds(a, b),
      moreRecentlyActiveId: moreRecentlyActiveId(a, b),
      olderId: olderId(a, b),
    };
  });
  const missingFields = findMissingFields(live.contacts, live.accounts);
  const invalidFields = findInvalidFields(live.contacts, live.accounts);
  const unknownAccountLinks = findUnknownAccountLinks(live.contacts, live.accounts);
  const ownerProblems = findOwnerProblems(live.contacts, live.accounts, live.users);
  return {
    counts: {
      contacts: live.contacts.length,
      accounts: live.accounts.length,
      duplicateContactPairs: contactPairs.length,
      duplicateAccountPairs: accountPairs.length,
      pairsAlreadyMerged: mergedPairs.length,
      recordsWithMissingFields: missingFields.length,
      recordsWithInvalidFields: new Set(invalidFields.map((row) => `${row.kind}:${row.id}`)).size,
      contactsWithUnknownAccount: unknownAccountLinks.length,
      recordsWithOwnerProblems: ownerProblems.length,
    },
    duplicates,
    mergedPairs,
    missingFields,
    invalidFields,
    unknownAccountLinks,
    ownerProblems,
  };
}

/**
 * Check a keep decision against the scan. `keepId` is a record id from the
 * pair's allowedKeepIds, or LEAVE_BOTH. Pass allowLeaveBoth: false for an
 * actual merge, which needs a survivor. A pair that holds a record an earlier
 * merge discarded is refused, whichever way round it is asked.
 */
export function validateMergeDecision(
  scan: HygieneScan,
  pairId: string,
  keepId: string,
  options: { allowLeaveBoth: boolean } = { allowLeaveBoth: true },
): Check {
  const merged = scan.mergedPairs.find(
    (m) => m.pairId === pairId || (pairId.startsWith(`${m.kind}:`) && otherIdInPair(pairId, m.discardId) !== null),
  );
  if (merged) {
    return {
      ok: false,
      problem:
        `${merged.discardId} was already merged into ${merged.keepId} (write ${merged.writeId}), ` +
        `so ${pairId} cannot be merged or decided again.`,
      allowedValues: [],
    };
  }
  const pair = scan.duplicates.find((p) => p.pairId === pairId);
  if (!pair) {
    return {
      ok: false,
      problem: `"${pairId}" is not a duplicate pair in the current scan.`,
      allowedValues: scan.duplicates.map((p) => p.pairId),
    };
  }
  const allowed = options.allowLeaveBoth ? [...pair.allowedKeepIds, LEAVE_BOTH] : [...pair.allowedKeepIds];
  if (allowed.includes(keepId)) return { ok: true };
  if (keepId === LEAVE_BOTH) {
    return { ok: false, problem: "A merge needs a record to keep; LEAVE_BOTH is not a merge.", allowedValues: allowed };
  }
  if (!pair.ids.includes(keepId)) {
    return { ok: false, problem: `"${keepId}" is not one of the two records in ${pairId}.`, allowedValues: allowed };
  }
  return {
    ok: false,
    problem:
      pair.allowedKeepIds.length === 0
        ? "Both records are linked to billing, so neither can be merged away."
        : `"${keepId}" cannot be kept: the other record is linked to billing and must survive.`,
    allowedValues: allowed,
  };
}

/** The decision, if the rules still allow it for the current scan; otherwise null. */
export function standingDecision<T extends { pairId: string; keepId: string }>(
  scan: HygieneScan,
  decision: T | undefined,
): T | null {
  return decision !== undefined && validateMergeDecision(scan, decision.pairId, decision.keepId).ok ? decision : null;
}

/** The record a merge would discard, or null when keepId is not in the pair. */
export function discardedId(pair: DuplicatePair, keepId: string): string | null {
  if (!pair.ids.includes(keepId)) return null;
  return pair.ids[0] === keepId ? pair.ids[1] : pair.ids[0];
}

// ---------- field updates ----------

/**
 * A field update is allowed only as a fix for something the scan flags:
 * filling an empty required field, replacing an invalid email or domain,
 * replacing an inactive or unknown owner, or replacing an accountId that
 * points at no account. The new value must be valid for the field.
 */
export function validateFieldUpdate(snapshot: CrmSnapshot, update: FieldUpdate): Check {
  const record = findRecord(snapshot, update.kind, update.id);
  if (!record) {
    const list: readonly { id: string }[] = update.kind === "contact" ? snapshot.contacts : snapshot.accounts;
    return { ok: false, problem: `No ${update.kind} with id "${update.id}".`, allowedValues: list.map((r) => r.id) };
  }
  const ownerNeedsFix = ["inactive", "unknown"].includes(ownerStatus(record.ownerId, snapshot.users));
  const accountNeedsFix =
    update.kind === "contact" && findUnknownAccountLinks([record as Contact], snapshot.accounts).length > 0;
  const fixable = [
    ...missingRequiredFields(update.kind, record),
    ...invalidRequiredFields(update.kind, record),
    ...(ownerNeedsFix ? ["ownerId"] : []),
    ...(accountNeedsFix ? ["accountId"] : []),
  ];
  if (!fixable.includes(update.field)) {
    return {
      ok: false,
      problem: `"${update.field}" on ${update.kind} ${update.id} is not flagged by the scan, so it may not be changed.`,
      allowedValues: fixable,
    };
  }
  const value = update.value.trim();
  if (value === "") return { ok: false, problem: "The new value is empty.", allowedValues: [] };
  if (update.field === "ownerId") {
    const active = snapshot.users.filter((u) => u.active).map((u) => u.id);
    if (!active.includes(value)) {
      return { ok: false, problem: `"${value}" is not an active user.`, allowedValues: active };
    }
  }
  if (update.field === "email" && cleanEmail(value) === null) {
    return { ok: false, problem: `"${value}" is not an email address.`, allowedValues: [] };
  }
  if (update.field === "domain" && normalizeDomain(value) === null) {
    return { ok: false, problem: `"${value}" is not a domain.`, allowedValues: [] };
  }
  if (update.field === "accountId") {
    const ids = snapshot.accounts.map((a) => a.id);
    if (!ids.includes(value)) return { ok: false, problem: `No account with id "${value}".`, allowedValues: ids };
  }
  return { ok: true };
}

/**
 * What an accepted update writes: the normalised domain, the cleaned address
 * (its "+tag" kept), and the trimmed text for every other field.
 */
export function storedFieldValue(field: string, value: string): string {
  const trimmed = value.trim();
  if (field === "email") return cleanEmail(trimmed) ?? trimmed;
  if (field === "domain") return normalizeDomain(trimmed) ?? trimmed;
  return trimmed;
}

// ---------- approval prompts ----------

/** What the approver reads for a merge. The discarded record is worked out from the pair id. */
export function mergePrompt(input: { pairId: string; keepId: string; reason: string }): string {
  const discard = otherIdInPair(input.pairId, input.keepId);
  return discard === null
    ? `Merge ${input.pairId}, keeping ${input.keepId}? ${input.reason}`
    : `Merge ${input.pairId}: keep ${input.keepId}, discard ${discard}? ${input.reason}`;
}

/** What the approver reads for a field update. It shows the value that would be stored. */
export function fieldUpdatePrompt(input: FieldUpdate & { reason: string }): string {
  const value = storedFieldValue(input.field, input.value);
  return `Set ${input.field} on ${input.kind} ${input.id} to "${value}"? ${input.reason}`;
}

// ---------- weekly summary ----------

export function wordCount(text: string): number {
  return text.trim() === "" ? 0 : text.trim().split(/\s+/).length;
}

/**
 * Everything in free text that is written like a record id, lower-cased and
 * without repeats. `pattern` is the provider's recordIdPattern; case is ignored.
 */
export function mentionedRecordIds(text: string, pattern: RegExp): string[] {
  const all = new RegExp(pattern.source, [...new Set(`${pattern.flags}gi`)].join(""));
  return [...new Set((text.match(all) ?? []).map((id) => id.toLowerCase()))];
}

/**
 * The summary must be non-empty and at most SUMMARY_MAX_WORDS words, and each
 * highlight at most HIGHLIGHT_MAX_WORDS words. Anything in them that is written
 * like a record id must be the id of a record in the snapshot.
 */
export function validateSummary(snapshot: CrmSnapshot, summary: string, highlights: readonly string[] = []): Check {
  const words = wordCount(summary);
  if (words === 0) return { ok: false, problem: "The summary is empty.", allowedValues: [] };
  if (words > SUMMARY_MAX_WORDS) {
    return {
      ok: false,
      problem: `The summary has ${words} words; the limit is ${SUMMARY_MAX_WORDS}.`,
      allowedValues: [],
    };
  }
  for (const [index, highlight] of highlights.entries()) {
    const count = wordCount(highlight);
    if (count > HIGHLIGHT_MAX_WORDS) {
      return {
        ok: false,
        problem: `Highlight ${index + 1} has ${count} words; the limit is ${HIGHLIGHT_MAX_WORDS}.`,
        allowedValues: [],
      };
    }
  }
  const known = [...snapshot.contacts, ...snapshot.accounts].map((r) => r.id);
  const knownLower = new Set(known.map((id) => id.toLowerCase()));
  const unknown = mentionedRecordIds([summary, ...highlights].join(" "), snapshot.recordIdPattern).filter(
    (id) => !knownLower.has(id),
  );
  if (unknown.length > 0) {
    return {
      ok: false,
      problem: `The summary mentions record ids that do not exist: ${unknown.join(", ")}.`,
      // Enough to correct a slip without sending a whole CRM's ids back to the model.
      allowedValues: known.slice(0, 50),
    };
  }
  return { ok: true };
}
