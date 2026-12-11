// The fixture data is part of the agent: the evals and the README rely on
// exactly these findings. This test pins them.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ACCOUNTS, CONTACTS, USERS } from "../agent/lib/fixtures.ts";
import { fixtureProvider } from "../agent/lib/fixture-provider.ts";
import { loadSnapshot } from "../agent/lib/providers.ts";
import { emailDomain, normalizeDomain, scanCrm } from "../agent/lib/rules.ts";

describe("fixtures", () => {
  it("use unique ids and only .example domains", () => {
    const ids = [...CONTACTS, ...ACCOUNTS, ...USERS].map((r) => r.id);
    assert.equal(new Set(ids).size, ids.length);
    for (const contact of CONTACTS) {
      const domain = emailDomain(contact.email);
      if (domain !== null) assert.match(domain, /\.example$/, contact.id);
    }
    for (const account of ACCOUNTS) {
      const domain = normalizeDomain(account.domain);
      if (domain !== null) assert.match(domain, /\.example$/, account.id);
    }
  });

  it("point at accounts that exist", () => {
    const accountIds = new Set(ACCOUNTS.map((a) => a.id));
    for (const contact of CONTACTS) {
      if (contact.accountId !== null) assert.ok(accountIds.has(contact.accountId), contact.id);
    }
  });
});

describe("fixture provider + scan", () => {
  it("loads the snapshot through the provider interface", async () => {
    const snapshot = await loadSnapshot(fixtureProvider);
    assert.equal(snapshot.contacts.length, 13);
    assert.equal(snapshot.accounts.length, 6);
    assert.equal(snapshot.users.length, 4);
    assert.equal(snapshot.recordIdPattern, fixtureProvider.recordIdPattern);
  });

  it("declares an id pattern that matches every fixture id and no user id", () => {
    const pattern = new RegExp(`^(?:${fixtureProvider.recordIdPattern.source})$`);
    for (const record of [...CONTACTS, ...ACCOUNTS]) assert.match(record.id, pattern);
    for (const user of USERS) assert.doesNotMatch(user.id, pattern);
  });

  it("finds exactly the planted problems", async () => {
    const scan = scanCrm(await loadSnapshot());
    assert.deepEqual(
      scan.duplicates.map((p) => [p.pairId, p.matchedOn, p.allowedKeepIds]),
      [
        ["contact:c_201+c_202", ["email", "name_and_domain"], ["c_201"]],
        ["contact:c_201+c_208", ["name_and_domain"], ["c_201"]],
        ["contact:c_202+c_208", ["name_and_domain"], ["c_202", "c_208"]],
        ["contact:c_203+c_204", ["name_and_domain"], ["c_203", "c_204"]],
        ["contact:c_209+c_210", ["email", "name_and_domain"], ["c_210"]],
        ["account:a_101+a_102", ["domain"], ["a_101"]],
        ["account:a_104+a_105", ["domain"], []],
      ],
    );
    assert.deepEqual(scan.missingFields, [
      { kind: "contact", id: "c_206", fields: ["accountId"] },
      { kind: "contact", id: "c_207", fields: ["email"] },
      { kind: "contact", id: "c_209", fields: ["ownerId"] },
      { kind: "account", id: "a_102", fields: ["industry"] },
      { kind: "account", id: "a_106", fields: ["domain"] },
    ]);
    // c_213's email is filled but is not an address: flagged, not silently skipped.
    assert.deepEqual(scan.invalidFields, [{ kind: "contact", id: "c_213", field: "email", value: "n/a" }]);
    assert.deepEqual(scan.ownerProblems, [
      { kind: "contact", id: "c_203", ownerId: "u_kell", reason: "inactive" },
      { kind: "contact", id: "c_211", ownerId: "u_rowe", reason: "unknown" },
      { kind: "account", id: "a_103", ownerId: "u_kell", reason: "inactive" },
    ]);
    assert.deepEqual(scan.unknownAccountLinks, []);
    assert.deepEqual(scan.counts, {
      contacts: 13,
      accounts: 6,
      duplicateContactPairs: 5,
      duplicateAccountPairs: 2,
      pairsAlreadyMerged: 0,
      recordsWithMissingFields: 5,
      recordsWithInvalidFields: 1,
      contactsWithUnknownAccount: 0,
      recordsWithOwnerProblems: 3,
    });
  });

  it("compares dates in code, including a record with no activity", async () => {
    const scan = scanCrm(await loadSnapshot());
    const pair = (id: string) => scan.duplicates.find((p) => p.pairId === id)!;
    // c_208 has never been active.
    assert.deepEqual([pair("contact:c_201+c_208").moreRecentlyActiveId, pair("contact:c_201+c_208").olderId], ["c_201", "c_201"]);
    assert.deepEqual([pair("contact:c_203+c_204").moreRecentlyActiveId, pair("contact:c_203+c_204").olderId], ["c_204", "c_203"]);
  });

  it("does not pair the two Cyrillic contacts: same first name, different people", async () => {
    const scan = scanCrm(await loadSnapshot());
    assert.ok(!scan.duplicates.some((p) => p.ids.includes("c_211") || p.ids.includes("c_212")));
  });
});
