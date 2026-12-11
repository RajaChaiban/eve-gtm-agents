import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  allowedKeepIds,
  applyRecordedFieldUpdates,
  applyRecordedMerges,
  cleanEmail,
  contactCompanyDomain,
  discardedId,
  emailDomain,
  fieldUpdatePrompt,
  filledFieldCount,
  findDuplicateAccounts,
  findDuplicateContacts,
  findInvalidFields,
  findMissingFields,
  findOwnerProblems,
  findUnknownAccountLinks,
  HIGHLIGHT_MAX_WORDS,
  invalidRequiredFields,
  makePairId,
  mentionedRecordIds,
  mergePrompt,
  missingRequiredFields,
  normalizeDomain,
  normalizeEmail,
  normalizeName,
  ownerStatus,
  scanCrm,
  standingDecision,
  storedFieldValue,
  SUMMARY_MAX_WORDS,
  validateFieldUpdate,
  validateMergeDecision,
  validateSummary,
  wordCount,
} from "../agent/lib/rules.ts";
import { LEAVE_BOTH } from "../agent/lib/types.ts";
import type { Account, Contact, CrmSnapshot, RecordedFieldUpdate, RecordedMerge, User } from "../agent/lib/types.ts";

const recordIdPattern = /\b[ac]_\d+\b/;

const users: User[] = [
  { id: "u_a", name: "Active Ann", active: true },
  { id: "u_b", name: "Active Bo", active: true },
  { id: "u_x", name: "Gone Gus", active: false },
];

function contact(id: string, over: Partial<Contact> = {}): Contact {
  return {
    id,
    firstName: "Priya",
    lastName: "Raman",
    email: `${id}@tallgrass.example`,
    title: "VP Engineering",
    phone: "+1 555 0101",
    accountId: "a_1",
    ownerId: "u_a",
    billingId: null,
    createdAt: "2025-01-01",
    lastActivityAt: "2026-01-01",
    ...over,
  };
}

function account(id: string, over: Partial<Account> = {}): Account {
  return {
    id,
    name: "Tallgrass Software",
    domain: `${id}.example`,
    industry: "Invoicing software",
    ownerId: "u_a",
    billingId: null,
    createdAt: "2025-01-01",
    lastActivityAt: "2026-01-01",
    ...over,
  };
}

const tallgrass = account("a_1", { domain: "tallgrass.example" });

describe("normalizeEmail", () => {
  it("trims, lower-cases and drops a +tag", () => {
    assert.equal(normalizeEmail("  Priya.Raman+webinar@Tallgrass.Example "), "priya.raman@tallgrass.example");
  });
  it("returns null for blanks and non-addresses", () => {
    for (const bad of ["", "   ", "priya", "priya@", "@tallgrass.example", "a b@c.example", "a@nodot", "+tag@c.example"]) {
      assert.equal(normalizeEmail(bad), null, bad);
    }
  });
  it("returns null for text that only contains an address", () => {
    for (const bad of [
      "mailto:a@x.example",
      "<a@x.example>",
      "a@x..example",
      "a@.example",
      "a@x.example:25",
      "a@-x.example",
      "a..b@x.example",
      ".a@x.example",
      "a.@x.example",
      "a@b@x.example",
    ]) {
      assert.equal(normalizeEmail(bad), null, bad);
    }
  });
  it("drops a trailing dot from the domain, so both spellings match", () => {
    assert.equal(normalizeEmail("a@x.example."), "a@x.example");
  });
});

describe("cleanEmail", () => {
  it("trims and lower-cases but keeps the +tag", () => {
    assert.equal(cleanEmail(" A+tag@X.example "), "a+tag@x.example");
    assert.equal(cleanEmail("mailto:a@x.example"), null);
  });
});

describe("emailDomain", () => {
  it("returns the lower-cased domain", () => {
    assert.equal(emailDomain("Priya@Tallgrass.Example"), "tallgrass.example");
  });
  it("returns null for a non-address", () => {
    assert.equal(emailDomain("nobody"), null);
  });
});

describe("normalizeDomain", () => {
  it("strips protocol, www, path, port, trailing dot and case", () => {
    for (const raw of [
      "tallgrass.example",
      "https://www.Tallgrass.example/",
      "HTTP://tallgrass.example/pricing?x=1",
      "www.tallgrass.example:443",
      " tallgrass.example. ",
    ]) {
      assert.equal(normalizeDomain(raw), "tallgrass.example", raw);
    }
  });
  it("keeps subdomains other than www", () => {
    assert.equal(normalizeDomain("app.tallgrass.example"), "app.tallgrass.example");
  });
  it("returns null for blank or dot-less text", () => {
    for (const bad of ["", "  ", "localhost", "not a domain.example"]) {
      assert.equal(normalizeDomain(bad), null, bad);
    }
  });
  it("returns null for text that is not a host name", () => {
    for (const bad of [
      ".",
      "..",
      ".example",
      "x..example",
      "a@x.example",
      "user:pw@x.example",
      "https://",
      "-x.example",
      "x_y.example",
      "mailto:x.example",
    ]) {
      assert.equal(normalizeDomain(bad), null, bad);
    }
  });
});

describe("normalizeName", () => {
  it("ignores case, accents, punctuation and extra spaces", () => {
    assert.equal(normalizeName(" Mára ", "  OSEI"), "mara osei");
    assert.equal(normalizeName("Anne-Marie", "O'Neil"), "anne marie oneil");
  });
  it("matches a name with and without its apostrophe", () => {
    assert.equal(normalizeName("Sean", "O'Brien"), "sean obrien");
    assert.equal(normalizeName("sean", "O’Brien"), "sean obrien");
    assert.equal(normalizeName("Sean", "OBrien"), "sean obrien");
  });
  it("keeps letters of every script, so different people stay different", () => {
    assert.equal(normalizeName("Anna", "Иванова"), "anna иванова");
    assert.notEqual(normalizeName("Anna", "Иванова"), normalizeName("Anna", "Петрова"));
    assert.equal(normalizeName("李", "雷"), "李 雷");
    assert.notEqual(normalizeName("李", "雷"), normalizeName("李", "娜"));
    assert.equal(normalizeName("Søren", "Łukasz"), "søren łukasz");
    assert.equal(normalizeName("Jürgen", "Groß"), "jurgen groß");
    // Vowel signs are marks, not accents: removing them would merge different names.
    assert.notEqual(normalizeName("राम", "शर्मा"), normalizeName("रीम", "शर्मा"));
  });
  it("returns null when nothing is left", () => {
    assert.equal(normalizeName(" ", "--"), null);
  });
});

describe("contactCompanyDomain", () => {
  it("prefers the account's domain", () => {
    const c = contact("c_1", { email: "priya@freemail.example" });
    assert.equal(contactCompanyDomain(c, [tallgrass]), "tallgrass.example");
  });
  it("falls back to the email domain when there is no account, or the account has no domain", () => {
    const noAccount = contact("c_1", { accountId: null, email: "p@pixelpine.example" });
    assert.equal(contactCompanyDomain(noAccount, [tallgrass]), "pixelpine.example");
    const blankDomain = contact("c_2", { accountId: "a_9", email: "p@lumenforge.example" });
    assert.equal(contactCompanyDomain(blankDomain, [account("a_9", { domain: "" })]), "lumenforge.example");
    assert.equal(contactCompanyDomain(contact("c_3", { accountId: "a_missing", email: "" }), [tallgrass]), null);
  });
  it("never treats a shared mail provider as the company", () => {
    const personal = contact("c_1", { accountId: null, email: "john1@freemail.example" });
    assert.equal(contactCompanyDomain(personal, [tallgrass]), null);
    // The account's own domain still counts.
    assert.equal(contactCompanyDomain(contact("c_2", { email: "p@freemail.example" }), [tallgrass]), "tallgrass.example");
  });
});

describe("makePairId", () => {
  it("is the same whichever way round the ids are given", () => {
    assert.equal(makePairId("contact", "c_2", "c_1"), "contact:c_1+c_2");
    assert.equal(makePairId("contact", "c_1", "c_2"), "contact:c_1+c_2");
  });
});

describe("findDuplicateContacts", () => {
  it("matches on normalised email", () => {
    const pairs = findDuplicateContacts(
      [
        contact("c_1", { email: "priya@tallgrass.example", firstName: "Priya" }),
        contact("c_2", { email: "PRIYA+event@tallgrass.example ", firstName: "P.", accountId: null }),
      ],
      [tallgrass],
    );
    assert.deepEqual(pairs, [
      { pairId: "contact:c_1+c_2", kind: "contact", ids: ["c_1", "c_2"], matchedOn: ["email"] },
    ]);
  });
  it("matches on name plus company domain when the emails differ", () => {
    const pairs = findDuplicateContacts(
      [
        contact("c_1", { email: "mara.osei@tallgrass.example", firstName: "Mara", lastName: "Osei" }),
        contact("c_2", { email: "m.osei@tallgrass.example", firstName: "Mára", lastName: "osei" }),
      ],
      [tallgrass],
    );
    assert.deepEqual(pairs.map((p) => p.matchedOn), [["name_and_domain"]]);
  });
  it("reports both reasons once when both match", () => {
    const pairs = findDuplicateContacts(
      [contact("c_2", { email: "p@tallgrass.example" }), contact("c_1", { email: "P@tallgrass.example" })],
      [tallgrass],
    );
    assert.equal(pairs.length, 1);
    assert.deepEqual(pairs[0]!.ids, ["c_1", "c_2"]);
    assert.deepEqual(pairs[0]!.matchedOn, ["email", "name_and_domain"]);
  });
  it("does not match the same name at different companies", () => {
    const pairs = findDuplicateContacts(
      [
        contact("c_1", { email: "jonas@northquay.example", accountId: null }),
        contact("c_2", { email: "jonas@pixelpine.example", accountId: null }),
      ],
      [],
    );
    assert.deepEqual(pairs, []);
  });
  it("does not match blank emails or blank names with each other", () => {
    const pairs = findDuplicateContacts(
      [
        contact("c_1", { email: "", firstName: "Dana", lastName: "Whitlock" }),
        contact("c_2", { email: "", firstName: "Sam", lastName: "Okafor" }),
        contact("c_3", { email: "x@other.example", firstName: "", lastName: "", accountId: null }),
        contact("c_4", { email: "y@other.example", firstName: " ", lastName: "", accountId: null }),
      ],
      [tallgrass],
    );
    assert.deepEqual(pairs, []);
  });
  it("does not match different non-Latin names at one company", () => {
    const pairs = findDuplicateContacts(
      [
        contact("c_1", { firstName: "Anna", lastName: "Иванова", email: "a.ivanova@tallgrass.example" }),
        contact("c_2", { firstName: "Anna", lastName: "Петрова", email: "a.petrova@tallgrass.example" }),
        contact("c_3", { firstName: "李", lastName: "雷", email: "li.lei@tallgrass.example" }),
        contact("c_4", { firstName: "李", lastName: "娜", email: "li.na@tallgrass.example" }),
      ],
      [tallgrass],
    );
    assert.deepEqual(pairs, []);
  });
  it("matches the same non-Latin name at one company", () => {
    const pairs = findDuplicateContacts(
      [
        contact("c_1", { firstName: "李", lastName: "雷", email: "li.lei@tallgrass.example" }),
        contact("c_2", { firstName: "李", lastName: "雷", email: "lei@tallgrass.example" }),
      ],
      [tallgrass],
    );
    assert.deepEqual(pairs.map((p) => p.matchedOn), [["name_and_domain"]]);
  });
  it("does not match the same name at a shared mail provider", () => {
    const john = { firstName: "John", lastName: "Smith", accountId: null };
    const pairs = findDuplicateContacts(
      [
        contact("c_1", { ...john, email: "john1@freemail.example" }),
        contact("c_2", { ...john, email: "jsmith77@freemail.example" }),
      ],
      [],
    );
    assert.deepEqual(pairs, []);
  });
  it("returns every pair of a group of three", () => {
    const same = { email: "p@tallgrass.example" };
    const pairs = findDuplicateContacts([contact("c_1", same), contact("c_2", same), contact("c_3", same)], [tallgrass]);
    assert.deepEqual(
      pairs.map((p) => p.pairId),
      ["contact:c_1+c_2", "contact:c_1+c_3", "contact:c_2+c_3"],
    );
  });
});

describe("findDuplicateAccounts", () => {
  it("matches on normalised domain", () => {
    const pairs = findDuplicateAccounts([
      account("a_2", { domain: "https://www.Tallgrass.example/" }),
      account("a_1", { domain: "tallgrass.example" }),
      account("a_3", { domain: "brightwell.example" }),
    ]);
    assert.deepEqual(pairs, [
      { pairId: "account:a_1+a_2", kind: "account", ids: ["a_1", "a_2"], matchedOn: ["domain"] },
    ]);
  });
  it("never matches blank domains, or equal names with different domains", () => {
    const pairs = findDuplicateAccounts([
      account("a_1", { domain: "" }),
      account("a_2", { domain: " " }),
      account("a_3", { domain: "one.example" }),
      account("a_4", { domain: "two.example" }),
    ]);
    assert.deepEqual(pairs, []);
  });
});

describe("missingRequiredFields / findMissingFields", () => {
  it("lists empty required fields, treating whitespace and null as empty", () => {
    assert.deepEqual(missingRequiredFields("contact", contact("c_1")), []);
    assert.deepEqual(
      missingRequiredFields("contact", contact("c_1", { firstName: " ", email: "", accountId: null, ownerId: "" })),
      ["firstName", "email", "accountId", "ownerId"],
    );
    assert.deepEqual(missingRequiredFields("account", account("a_1", { domain: "", industry: "  " })), [
      "domain",
      "industry",
    ]);
  });
  it("does not require optional fields", () => {
    assert.deepEqual(missingRequiredFields("contact", contact("c_1", { title: "", phone: "" })), []);
  });
  it("returns only records that miss something, contacts first", () => {
    const rows = findMissingFields(
      [contact("c_1"), contact("c_2", { email: "" })],
      [account("a_1", { industry: "" }), account("a_2")],
    );
    assert.deepEqual(rows, [
      { kind: "contact", id: "c_2", fields: ["email"] },
      { kind: "account", id: "a_1", fields: ["industry"] },
    ]);
  });
});

describe("findUnknownAccountLinks", () => {
  it("lists contacts whose accountId points at no account, but not blank ones", () => {
    const rows = findUnknownAccountLinks(
      [contact("c_1"), contact("c_2", { accountId: "ghost" }), contact("c_3", { accountId: null })],
      [tallgrass],
    );
    assert.deepEqual(rows, [{ id: "c_2", accountId: "ghost" }]);
  });
});

describe("ownerStatus / findOwnerProblems", () => {
  it("classifies an owner id", () => {
    assert.equal(ownerStatus("u_a", users), "active");
    assert.equal(ownerStatus("u_x", users), "inactive");
    assert.equal(ownerStatus("u_nobody", users), "unknown");
    assert.equal(ownerStatus(" ", users), "missing");
  });
  it("lists inactive and unknown owners, but not blank or active ones", () => {
    const rows = findOwnerProblems(
      [contact("c_1"), contact("c_2", { ownerId: "u_x" }), contact("c_3", { ownerId: "" })],
      [account("a_1", { ownerId: "u_nobody" }), account("a_2", { ownerId: "u_b" })],
      users,
    );
    assert.deepEqual(rows, [
      { kind: "contact", id: "c_2", ownerId: "u_x", reason: "inactive" },
      { kind: "account", id: "a_1", ownerId: "u_nobody", reason: "unknown" },
    ]);
  });
});

describe("filledFieldCount", () => {
  it("counts non-empty fields, including optional ones", () => {
    assert.equal(filledFieldCount("contact", contact("c_1")), 7);
    assert.equal(filledFieldCount("contact", contact("c_1", { title: "", phone: " ", accountId: null })), 4);
    assert.equal(filledFieldCount("account", account("a_1", { industry: "" })), 3);
  });
});

describe("allowedKeepIds", () => {
  const free = { id: "x", billingId: null };
  const linked = { id: "y", billingId: "bill_1" };
  it("allows either record when neither is linked to billing", () => {
    assert.deepEqual(allowedKeepIds(free, { id: "z", billingId: "" }), ["x", "z"]);
  });
  it("allows only the billing-linked record", () => {
    assert.deepEqual(allowedKeepIds(free, linked), ["y"]);
    assert.deepEqual(allowedKeepIds(linked, free), ["y"]);
  });
  it("allows neither when both are linked", () => {
    assert.deepEqual(allowedKeepIds(linked, { id: "z", billingId: "bill_2" }), []);
  });
});

const snapshot: CrmSnapshot = {
  recordIdPattern,
  users,
  accounts: [
    account("a_1", { domain: "tallgrass.example", billingId: "bill_1" }),
    account("a_2", { domain: "www.tallgrass.example", billingId: "bill_2" }),
    account("a_3", { domain: "brightwell.example", ownerId: "u_x" }),
  ],
  contacts: [
    contact("c_1", { email: "p@tallgrass.example", billingId: "bc_1" }),
    contact("c_2", { email: "P@tallgrass.example", title: "", ownerId: "u_x" }),
    contact("c_3", { firstName: "Mara", lastName: "Osei", email: "mara@brightwell.example", accountId: "a_3" }),
    contact("c_4", { firstName: "Mara", lastName: "Osei", email: "", accountId: "a_3" }),
  ],
};

describe("scanCrm", () => {
  const scan = scanCrm(snapshot);
  it("counts what it found", () => {
    assert.deepEqual(scan.counts, {
      contacts: 4,
      accounts: 3,
      duplicateContactPairs: 2,
      duplicateAccountPairs: 1,
      pairsAlreadyMerged: 0,
      recordsWithMissingFields: 1,
      recordsWithInvalidFields: 0,
      contactsWithUnknownAccount: 0,
      recordsWithOwnerProblems: 2,
    });
  });
  it("compares the dates of a pair in code", () => {
    const facts = (a: Partial<Contact>, b: Partial<Contact>) => {
      const same = { email: "p@tallgrass.example" };
      const pair = scanCrm({
        recordIdPattern,
        users,
        accounts: [tallgrass],
        contacts: [contact("c_1", { ...same, ...a }), contact("c_2", { ...same, ...b })],
      }).duplicates[0]!;
      return [pair.moreRecentlyActiveId, pair.olderId];
    };
    assert.deepEqual(
      facts({ createdAt: "2024-03-01", lastActivityAt: "2026-01-05" }, { createdAt: "2025-03-01", lastActivityAt: "2026-11-05" }),
      ["c_2", "c_1"],
    );
    // No activity at all is older than any activity.
    assert.deepEqual(facts({ lastActivityAt: null }, { createdAt: "2024-01-01" }), ["c_2", "c_2"]);
    // Equal, missing or unreadable dates give no answer.
    assert.deepEqual(facts({}, {}), [null, null]);
    assert.deepEqual(facts({ lastActivityAt: null }, { lastActivityAt: null }), [null, null]);
    assert.deepEqual(facts({ createdAt: "soon", lastActivityAt: "never" }, {}), ["c_2", null]);
  });
  it("reports a contact whose account does not exist", () => {
    const scan = scanCrm({ ...snapshot, contacts: [contact("c_9", { accountId: "ghost", email: "g@ghost.example" })] });
    assert.deepEqual(scan.unknownAccountLinks, [{ id: "c_9", accountId: "ghost" }]);
    assert.equal(scan.counts.contactsWithUnknownAccount, 1);
  });
  it("attaches both records, their facts and the allowed survivors to each pair", () => {
    const pair = scan.duplicates.find((p) => p.pairId === "contact:c_1+c_2")!;
    assert.deepEqual(pair.allowedKeepIds, ["c_1"]);
    assert.deepEqual(
      pair.records.map((r) => [r.record.id, r.filledFieldCount, r.billingLinked, r.ownerStatus]),
      [
        ["c_1", 7, true, "active"],
        ["c_2", 6, false, "inactive"],
      ],
    );
    assert.deepEqual(scan.duplicates.find((p) => p.pairId === "contact:c_3+c_4")!.allowedKeepIds, ["c_3", "c_4"]);
    assert.deepEqual(scan.duplicates.find((p) => p.pairId === "account:a_1+a_2")!.allowedKeepIds, []);
  });
  it("is empty for an empty CRM", () => {
    const empty = scanCrm({ recordIdPattern, contacts: [], accounts: [], users: [] });
    assert.deepEqual([empty.duplicates, empty.missingFields, empty.ownerProblems], [[], [], []]);
  });
});

describe("recorded merges", () => {
  const mergedMara: RecordedMerge = {
    id: "sess_1:call_1",
    kind: "contact",
    pairId: "contact:c_3+c_4",
    keepId: "c_3",
    discardId: "c_4",
  };
  const scan = scanCrm(snapshot, [mergedMara]);

  it("closes a merged pair: not an open duplicate, not counted, the discarded record not scanned", () => {
    assert.deepEqual(
      scan.duplicates.map((p) => p.pairId),
      ["contact:c_1+c_2", "account:a_1+a_2"],
    );
    assert.deepEqual(scan.mergedPairs, [
      { pairId: "contact:c_3+c_4", kind: "contact", keepId: "c_3", discardId: "c_4", writeId: "sess_1:call_1" },
    ]);
    assert.equal(scan.counts.contacts, 3);
    assert.equal(scan.counts.duplicateContactPairs, 1);
    assert.equal(scan.counts.pairsAlreadyMerged, 1);
    // c_4 had an empty email; it is merged away, so it is no longer a finding.
    assert.deepEqual(scan.missingFields, []);
  });
  it("refuses to merge the pair again, in either direction, and names the earlier write", () => {
    for (const keepId of ["c_3", "c_4"]) {
      const check = validateMergeDecision(scan, "contact:c_3+c_4", keepId, { allowLeaveBoth: false });
      assert.equal(check.ok, false, keepId);
      assert.match(!check.ok ? check.problem : "", /already merged.*sess_1:call_1/);
      assert.deepEqual(!check.ok && check.allowedValues, []);
    }
    assert.equal(validateMergeDecision(scan, "contact:c_3+c_4", LEAVE_BOTH).ok, false);
  });
  it("still allows the same merge when nothing is recorded", () => {
    const fresh = scanCrm(snapshot);
    assert.deepEqual(validateMergeDecision(fresh, "contact:c_3+c_4", "c_4", { allowLeaveBoth: false }), { ok: true });
    assert.deepEqual(fresh.mergedPairs, []);
  });
  it("closes every pair of a group that contains the discarded record", () => {
    const same = { email: "p@tallgrass.example" };
    const three: CrmSnapshot = {
      recordIdPattern,
      users,
      accounts: [tallgrass],
      contacts: [contact("c_1", same), contact("c_2", same), contact("c_3", same)],
    };
    const merged = scanCrm(three, [{ id: "w1", kind: "contact", pairId: "contact:c_1+c_2", keepId: "c_1", discardId: "c_2" }]);
    assert.deepEqual(
      merged.duplicates.map((p) => p.pairId),
      ["contact:c_1+c_3"],
    );
    assert.equal(validateMergeDecision(merged, "contact:c_2+c_3", "c_3", { allowLeaveBoth: false }).ok, false);
  });
  it("moves the contacts of a merged-away account to the surviving account", () => {
    const twoAccounts: CrmSnapshot = {
      recordIdPattern,
      users,
      accounts: [tallgrass, account("a_2", { domain: "www.tallgrass.example" })],
      contacts: [contact("c_1", { accountId: "a_2" })],
    };
    const merge: RecordedMerge = { id: "w1", kind: "account", pairId: "account:a_1+a_2", keepId: "a_1", discardId: "a_2" };
    const live = applyRecordedMerges(twoAccounts, [merge]);
    assert.deepEqual(live.accounts.map((a) => a.id), ["a_1"]);
    assert.equal(live.contacts[0]!.accountId, "a_1");
    assert.deepEqual(scanCrm(twoAccounts, [merge]).unknownAccountLinks, []);
    // The input is not changed.
    assert.equal(twoAccounts.contacts[0]!.accountId, "a_2");
  });
  it("ignores a merge of the other record kind and one whose record is already gone", () => {
    const otherKind: RecordedMerge = { ...mergedMara, kind: "account" };
    const gone: RecordedMerge = { id: "w9", kind: "contact", pairId: "contact:c_1+c_99", keepId: "c_1", discardId: "c_99" };
    const untouched = scanCrm(snapshot, [otherKind, gone]);
    assert.equal(untouched.counts.contacts, 4);
    assert.deepEqual(untouched.mergedPairs, []);
  });
  it("refuses a field update on a merged-away record", () => {
    const live = applyRecordedMerges(snapshot, [mergedMara]);
    const check = validateFieldUpdate(live, { kind: "contact", id: "c_4", field: "email", value: "m@brightwell.example" });
    assert.equal(check.ok, false);
  });
});

describe("standingDecision", () => {
  const scan = scanCrm(snapshot);
  it("keeps a decision the rules still allow", () => {
    const decision = { pairId: "contact:c_3+c_4", keepId: "c_4", reasons: ["r"] };
    assert.equal(standingDecision(scan, decision), decision);
    assert.notEqual(standingDecision(scan, { pairId: "account:a_1+a_2", keepId: LEAVE_BOTH }), null);
  });
  it("drops a decision the rules no longer allow, and a missing one", () => {
    // c_1 is linked to billing, so an old decision to keep c_2 no longer stands.
    assert.equal(standingDecision(scan, { pairId: "contact:c_1+c_2", keepId: "c_2" }), null);
    assert.equal(standingDecision(scan, { pairId: "contact:c_7+c_8", keepId: "c_7" }), null);
    assert.equal(standingDecision(scan, undefined), null);
  });
});

describe("validateMergeDecision", () => {
  const scan = scanCrm(snapshot);
  it("accepts an allowed record or LEAVE_BOTH", () => {
    assert.deepEqual(validateMergeDecision(scan, "contact:c_3+c_4", "c_4"), { ok: true });
    assert.deepEqual(validateMergeDecision(scan, "contact:c_1+c_2", "c_1"), { ok: true });
    assert.deepEqual(validateMergeDecision(scan, "account:a_1+a_2", LEAVE_BOTH), { ok: true });
  });
  it("refuses to discard a billing-linked record", () => {
    const check = validateMergeDecision(scan, "contact:c_1+c_2", "c_2");
    assert.equal(check.ok, false);
    assert.deepEqual(!check.ok && check.allowedValues, ["c_1", LEAVE_BOTH]);
  });
  it("offers only LEAVE_BOTH when both records are linked to billing", () => {
    const check = validateMergeDecision(scan, "account:a_1+a_2", "a_1");
    assert.deepEqual(!check.ok && check.allowedValues, [LEAVE_BOTH]);
  });
  it("refuses an unknown pair and lists the real ones", () => {
    const check = validateMergeDecision(scan, "contact:c_1+c_3", "c_1");
    assert.deepEqual(!check.ok && check.allowedValues, ["contact:c_1+c_2", "contact:c_3+c_4", "account:a_1+a_2"]);
  });
  it("refuses a record that is not in the pair", () => {
    const check = validateMergeDecision(scan, "contact:c_3+c_4", "c_1");
    assert.equal(check.ok, false);
    assert.match(!check.ok ? check.problem : "", /not one of the two records/);
  });
  it("refuses LEAVE_BOTH for an actual merge", () => {
    const check = validateMergeDecision(scan, "contact:c_3+c_4", LEAVE_BOTH, { allowLeaveBoth: false });
    assert.deepEqual(!check.ok && check.allowedValues, ["c_3", "c_4"]);
    assert.deepEqual(validateMergeDecision(scan, "contact:c_3+c_4", "c_3", { allowLeaveBoth: false }), { ok: true });
  });
});

describe("discardedId", () => {
  const pair = scanCrm(snapshot).duplicates[0]!;
  it("returns the other record of the pair", () => {
    assert.equal(discardedId(pair, "c_1"), "c_2");
    assert.equal(discardedId(pair, "c_2"), "c_1");
    assert.equal(discardedId(pair, "c_9"), null);
  });
});

describe("validateFieldUpdate", () => {
  const update = (kind: "contact" | "account", id: string, field: string, value: string) =>
    validateFieldUpdate(snapshot, { kind, id, field, value });
  it("allows filling an empty required field with a valid value", () => {
    assert.deepEqual(update("contact", "c_4", "email", "mara.osei@brightwell.example"), { ok: true });
  });
  it("refuses an invalid email", () => {
    assert.equal(update("contact", "c_4", "email", "mara at brightwell").ok, false);
    assert.equal(update("contact", "c_4", "email", "mailto:a@x.example").ok, false);
    assert.equal(update("contact", "c_4", "email", "<a@x.example>").ok, false);
  });
  it("allows replacing an inactive owner with an active user only", () => {
    assert.deepEqual(update("account", "a_3", "ownerId", "u_b"), { ok: true });
    const inactive = update("account", "a_3", "ownerId", "u_x");
    assert.deepEqual(!inactive.ok && inactive.allowedValues, ["u_a", "u_b"]);
    assert.equal(update("contact", "c_2", "ownerId", "u_nobody").ok, false);
  });
  it("refuses a field the scan did not flag, and says which are flagged", () => {
    const filled = update("contact", "c_1", "email", "new@tallgrass.example");
    assert.deepEqual(!filled.ok && filled.allowedValues, []);
    const activeOwner = update("contact", "c_3", "ownerId", "u_b");
    assert.equal(activeOwner.ok, false);
    const optional = update("contact", "c_2", "title", "CTO");
    assert.deepEqual(!optional.ok && optional.allowedValues, ["ownerId"]);
  });
  it("refuses an unknown record and a blank value", () => {
    const unknown = update("account", "a_9", "industry", "Software");
    assert.deepEqual(!unknown.ok && unknown.allowedValues, ["a_1", "a_2", "a_3"]);
    assert.equal(update("contact", "c_4", "email", "   ").ok, false);
  });
  it("checks domain and accountId values", () => {
    const snap: CrmSnapshot = {
      recordIdPattern,
      users,
      accounts: [account("a_1", { domain: "" })],
      contacts: [contact("c_1", { accountId: null }), contact("c_2", { accountId: "ghost" })],
    };
    const run = (kind: "contact" | "account", id: string, field: string, value: string) =>
      validateFieldUpdate(snap, { kind, id, field, value });
    assert.deepEqual(run("account", "a_1", "domain", "lumenforge.example"), { ok: true });
    assert.equal(run("account", "a_1", "domain", "lumen forge").ok, false);
    assert.equal(run("account", "a_1", "domain", ".").ok, false);
    assert.equal(run("account", "a_1", "domain", "a@x.example").ok, false);
    // An accountId that points at no account is a flagged problem, so it can be fixed.
    assert.deepEqual(run("contact", "c_2", "accountId", "a_1"), { ok: true });
    assert.equal(run("contact", "c_2", "accountId", "ghost").ok, false);
    assert.deepEqual(run("contact", "c_1", "accountId", "a_1"), { ok: true });
    assert.equal(run("contact", "c_1", "accountId", "a_404").ok, false);
  });
  it("allows replacing an invalid email or domain, with a valid value only", () => {
    const snap: CrmSnapshot = {
      recordIdPattern,
      users,
      accounts: [account("a_1", { domain: "tallgrass" })],
      contacts: [contact("c_1", { email: "n/a" })],
    };
    const run = (kind: "contact" | "account", id: string, field: string, value: string) =>
      validateFieldUpdate(snap, { kind, id, field, value });
    assert.deepEqual(run("contact", "c_1", "email", "p@tallgrass.example"), { ok: true });
    assert.equal(run("contact", "c_1", "email", "unknown").ok, false);
    assert.deepEqual(run("account", "a_1", "domain", "tallgrass.example"), { ok: true });
    assert.equal(run("account", "a_1", "domain", "tallgrass").ok, false);
  });
});

describe("invalidRequiredFields / findInvalidFields", () => {
  it("flags a required email or domain that is filled but not valid", () => {
    assert.deepEqual(invalidRequiredFields("contact", contact("c_1", { email: "n/a" })), ["email"]);
    assert.deepEqual(invalidRequiredFields("contact", contact("c_1", { email: "unknown" })), ["email"]);
    assert.deepEqual(invalidRequiredFields("account", account("a_1", { domain: "tallgrass" })), ["domain"]);
  });
  it("does not flag valid, blank or optional values", () => {
    assert.deepEqual(invalidRequiredFields("contact", contact("c_1")), []);
    assert.deepEqual(invalidRequiredFields("contact", contact("c_1", { email: " ", phone: "n/a" })), []);
    assert.deepEqual(invalidRequiredFields("account", account("a_1", { domain: "https://www.X.example/" })), []);
    assert.deepEqual(invalidRequiredFields("account", account("a_1", { domain: "" })), []);
  });
  it("lists each bad value once, contacts first, and scanCrm counts them", () => {
    const contacts = [contact("c_1"), contact("c_2", { email: "unknown" })];
    const accounts = [account("a_1", { domain: "tallgrass" })];
    const rows = findInvalidFields(contacts, accounts);
    assert.deepEqual(rows, [
      { kind: "contact", id: "c_2", field: "email", value: "unknown" },
      { kind: "account", id: "a_1", field: "domain", value: "tallgrass" },
    ]);
    const scan = scanCrm({ recordIdPattern, users, contacts, accounts });
    assert.deepEqual(scan.invalidFields, rows);
    assert.equal(scan.counts.recordsWithInvalidFields, 2);
    assert.deepEqual(scan.missingFields, []);
  });
});

describe("applyRecordedFieldUpdates", () => {
  const fix = (over: Partial<RecordedFieldUpdate>): RecordedFieldUpdate => ({
    id: "w1",
    kind: "account",
    recordId: "a_3",
    field: "ownerId",
    value: "u_b",
    ...over,
  });

  it("sets the stored value, so the problem is no longer flagged or fixable", () => {
    const updated = applyRecordedFieldUpdates(snapshot, [fix({})]);
    assert.equal(updated.accounts.find((a) => a.id === "a_3")!.ownerId, "u_b");
    const scan = scanCrm(updated);
    assert.ok(!scan.ownerProblems.some((p) => p.id === "a_3"));
    const again = validateFieldUpdate(updated, { kind: "account", id: "a_3", field: "ownerId", value: "u_a" });
    assert.equal(again.ok, false);
    assert.match(!again.ok ? again.problem : "", /not flagged/);
  });
  it("fills an empty field", () => {
    const updated = applyRecordedFieldUpdates(snapshot, [
      fix({ kind: "contact", recordId: "c_4", field: "email", value: "mara.o@brightwell.example" }),
    ]);
    assert.deepEqual(scanCrm(updated).missingFields, []);
  });
  it("keeps the latest value for each record and field", () => {
    const updated = applyRecordedFieldUpdates(snapshot, [
      fix({ id: "w1", value: "u_a" }),
      fix({ id: "w2", field: "industry", value: "Analytics" }),
      fix({ id: "w3", value: "u_b" }),
    ]);
    const a3 = updated.accounts.find((a) => a.id === "a_3")!;
    assert.deepEqual([a3.ownerId, a3.industry], ["u_b", "Analytics"]);
  });
  it("ignores fields that are not required, unknown kinds and unknown records, and leaves the input alone", () => {
    const updated = applyRecordedFieldUpdates(snapshot, [
      fix({ field: "billingId", value: "bill_9" }),
      fix({ kind: "lead" as RecordedFieldUpdate["kind"] }),
      fix({ recordId: "a_404" }),
    ]);
    assert.deepEqual(updated, snapshot);
    applyRecordedFieldUpdates(snapshot, [fix({})]);
    assert.equal(snapshot.accounts.find((a) => a.id === "a_3")!.ownerId, "u_x");
  });
});

describe("storedFieldValue", () => {
  it("stores the normalised form, not the text as typed", () => {
    assert.equal(storedFieldValue("domain", "https://www.Foo.example/path"), "foo.example");
    assert.equal(storedFieldValue("email", " A+tag@X.example "), "a+tag@x.example");
    assert.equal(storedFieldValue("ownerId", " u_b "), "u_b");
    assert.equal(storedFieldValue("industry", " Developer tools "), "Developer tools");
  });
});

describe("approval prompts", () => {
  it("names the record a merge discards", () => {
    const prompt = mergePrompt({ pairId: "contact:c_201+c_202", keepId: "c_201", reason: "Billing link." });
    assert.match(prompt, /keep c_201/i);
    assert.match(prompt, /discard c_202/i);
    assert.match(prompt, /Billing link\./);
    assert.match(mergePrompt({ pairId: "contact:c_201+c_202", keepId: "c_202", reason: "r" }), /discard c_201/i);
  });
  it("still asks when the keepId is not in the pair id", () => {
    assert.match(mergePrompt({ pairId: "nonsense", keepId: "c_1", reason: "r" }), /nonsense.*c_1/);
  });
  it("shows the value that would be stored", () => {
    const prompt = fieldUpdatePrompt({
      kind: "account",
      id: "a_106",
      field: "domain",
      value: "https://www.LumenForge.example/",
      reason: "From the website.",
    });
    assert.match(prompt, /domain on account a_106 to "lumenforge\.example"/);
  });
});

describe("wordCount / mentionedRecordIds", () => {
  it("counts words", () => {
    assert.equal(wordCount(""), 0);
    assert.equal(wordCount("  two\n words  "), 2);
  });
  it("finds record ids without repeats", () => {
    assert.deepEqual(
      mentionedRecordIds("Keep c_201 over c_202; a_101 and c_201 again. abc_1 is not one.", recordIdPattern),
      ["c_201", "c_202", "a_101"],
    );
  });
  it("ignores case and uses whatever pattern the provider declares", () => {
    assert.deepEqual(mentionedRecordIds("C_201 and c_201", recordIdPattern), ["c_201"]);
    assert.deepEqual(mentionedRecordIds("Keep 003AB over 003zz.", /\b003[a-z]{2}\b/), ["003ab", "003zz"]);
  });
});

describe("validateSummary", () => {
  it("accepts a short summary that mentions real records", () => {
    assert.deepEqual(validateSummary(snapshot, "Keep c_1 over c_2. a_3 needs a new owner.", ["Look at c_3."]), {
      ok: true,
    });
  });
  it("refuses an empty or too long summary", () => {
    assert.equal(validateSummary(snapshot, "  ").ok, false);
    const limit = Array.from({ length: SUMMARY_MAX_WORDS }, () => "word").join(" ");
    assert.deepEqual(validateSummary(snapshot, limit), { ok: true });
    assert.equal(validateSummary(snapshot, `${limit} more`).ok, false);
  });
  it("refuses record ids that do not exist, in the summary or the highlights", () => {
    const inSummary = validateSummary(snapshot, "Merge c_77 into c_1.");
    assert.match(!inSummary.ok ? inSummary.problem : "", /c_77/);
    assert.equal(validateSummary(snapshot, "All fine.", ["a_500 has no owner."]).ok, false);
    assert.equal(validateSummary(snapshot, "Merge C_77 into C_1.").ok, false);
    assert.deepEqual(validateSummary(snapshot, "Keep C_1."), { ok: true });
  });
  it("checks ids in the format the provider declares", () => {
    const other: CrmSnapshot = {
      recordIdPattern: /\b003[a-z]{2}\b/,
      users,
      accounts: [],
      contacts: [contact("003AB")],
    };
    assert.deepEqual(validateSummary(other, "Keep 003AB. c_77 is not an id here."), { ok: true });
    const check = validateSummary(other, "Keep 003ZZ.");
    assert.match(!check.ok ? check.problem : "", /003zz/i);
  });
  it("limits the length of each highlight", () => {
    const limit = Array.from({ length: HIGHLIGHT_MAX_WORDS }, () => "word").join(" ");
    assert.deepEqual(validateSummary(snapshot, "Fine.", [limit, "Short."]), { ok: true });
    const check = validateSummary(snapshot, "Fine.", ["Short.", `${limit} more`]);
    assert.match(!check.ok ? check.problem : "", /Highlight 2 has 26 words/);
  });
});
